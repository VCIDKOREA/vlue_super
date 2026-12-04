import type { PaidBillingCycle } from "./membershipBmConstants.js";
import { loadPricingConfig } from "../pricing/pricingConfigService.js";
import { resolveMembershipCheckoutAmountKrw } from "./personalComboPricing.js";
import { resolveMembershipAccessSafe } from "./membershipAccessService.js";
import {
  isAllowedMonthlyChargeKrw,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  PRICE_SPACE_WORLD_MONTHLY_KRW,
  MAX_FAMILY_MEMBERS
} from "@vlue/shared";

/**
 * 멤버십 checkout 금액 가드 — 기본 2,200 / 개인 DCC 5,600 / 가족 700×N / 공식 14,100 / SPACE 28,300
 */
export async function assertMembershipCheckoutAmountKrw(
  userId: string,
  billingCycle: PaidBillingCycle,
  requestedAmountKrw: number,
  opts: { isPersonalCombo?: boolean; isDiscounted?: boolean } = {}
) {
  const amount = Math.floor(Number(requestedAmountKrw) || 0);

  if (isAllowedMonthlyChargeKrw(amount)) {
    if (
      amount > 0 &&
      amount % PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW === 0 &&
      amount <= PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW * MAX_FAMILY_MEMBERS &&
      amount !== PRICE_PERSONAL_DCC_MONTHLY_KRW &&
      amount !== PRICE_SPACE_WORLD_MONTHLY_KRW
    ) {
      const access = await resolveMembershipAccessSafe(userId);
      if (!access.hasPrimarySoho && !access.hasDccAddon && !access.isOfficialOrg) {
        throw new Error("가족보호 옵션은 기본(월 2,200원) 또는 개인 DCC(월 5,600원) 이용 중일 때 추가할 수 있습니다.");
      }
    }
    return {
      cycle: "monthly" as const,
      amountKrw: amount,
      listPriceKrw: amount,
      isPersonalCombo: Boolean(opts.isPersonalCombo),
      reason: "launch_pricing" as const
    };
  }

  const quote = await resolveMembershipCheckoutAmountKrw(userId, billingCycle, {
    isDiscounted: opts.isDiscounted
  });

  if (opts.isPersonalCombo && !quote.isPersonalCombo) {
    throw new Error("회사 인증이 만료되었거나 콤보 요금제를 이용할 수 없습니다.");
  }

  if (quote.amountKrw !== amount) {
    throw new Error(
      `멤버십 결제 금액 불일치: 요청 ${amount.toLocaleString("ko-KR")}원, 정책 ${quote.amountKrw.toLocaleString("ko-KR")}원`
    );
  }

  return quote;
}

/** DCC는 본체(5,600)에 포함 — 별도 추가결제 경로 폐지 안내 */
export async function assertBroadcastCheckoutAmountKrw(
  userId: string,
  billingCycle: PaidBillingCycle,
  requestedAmountKrw: number
) {
  void billingCycle;
  void userId;
  const cfg = await loadPricingConfig();
  const plan = cfg.plans.personal_dcc || cfg.plans.dcc_addon || cfg.plans.soho_broadcast_addon;
  const expected = Number(plan?.monthlyKrw) || PRICE_PERSONAL_DCC_MONTHLY_KRW;
  if (requestedAmountKrw !== expected && requestedAmountKrw !== PRICE_PERSONAL_DCC_MONTHLY_KRW) {
    throw new Error(
      `개인 DCC 금액 불일치: 요청 ${requestedAmountKrw.toLocaleString("ko-KR")}원, 정책 ${PRICE_PERSONAL_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원`
    );
  }
  return {
    amountKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    planSku: "personal_dcc",
    cycle: "monthly" as const
  };
}
