import type { PaidBillingCycle } from "./membershipBmConstants.js";
import { loadPricingConfig } from "../pricing/pricingConfigService.js";
import { resolveMembershipCheckoutAmountKrw } from "./personalComboPricing.js";
import { resolveMembershipAccessSafe } from "./membershipAccessService.js";

const LAUNCH_ALLOWED_KRW = new Set([2200, 1100, 3300, 14100, 0]);

/**
 * 멤버십 checkout 금액 가드 — 정식 출시 금액(2,200/1,100/3,300/14,100) 허용
 */
export async function assertMembershipCheckoutAmountKrw(
  userId: string,
  billingCycle: PaidBillingCycle,
  requestedAmountKrw: number,
  opts: { isPersonalCombo?: boolean; isDiscounted?: boolean } = {}
) {
  const amount = Math.floor(Number(requestedAmountKrw) || 0);

  if (LAUNCH_ALLOWED_KRW.has(amount)) {
    if (amount === 1100) {
      const access = await resolveMembershipAccessSafe(userId);
      if (access.hasDccAddon || access.isOfficialOrg) {
        throw new Error("이미 DCC가 적용된 계정입니다. 중복 결제는 불가합니다.");
      }
      if (!access.hasPrimarySoho) {
        throw new Error("DCC 추가는 개인 유료(월 2,200원) 이용 회원만 가능합니다.");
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

/** DCC 추가(구 broadcast) — Primary 보유 + 1,100원 */
export async function assertBroadcastCheckoutAmountKrw(
  userId: string,
  billingCycle: PaidBillingCycle,
  requestedAmountKrw: number
) {
  void billingCycle;
  const cfg = await loadPricingConfig();
  const plan = cfg.plans.dcc_addon || cfg.plans.soho_broadcast_addon;
  const expected = plan.monthlyKrw;
  if (requestedAmountKrw !== expected) {
    throw new Error(
      `DCC 추가 금액 불일치: 요청 ${requestedAmountKrw.toLocaleString("ko-KR")}원, 정책 ${expected.toLocaleString("ko-KR")}원`
    );
  }
  const access = await resolveMembershipAccessSafe(userId);
  if (access.hasDccAddon || access.isOfficialOrg) {
    throw new Error("이미 DCC가 적용된 계정입니다. 중복 결제는 불가합니다.");
  }
  if (!access.hasPrimarySoho) {
    throw new Error("DCC 추가는 개인 유료 Primary 계정이 먼저 필요합니다.");
  }
  return { amountKrw: expected, planSku: plan.sku, cycle: "monthly" as const };
}
