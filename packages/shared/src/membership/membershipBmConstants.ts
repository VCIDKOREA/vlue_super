import {
  PRICE_LIST_MONTHLY_KRW,
  PRICE_MOBILE_PROMO_ANNUAL_KRW,
  PRICE_MOBILE_PROMO_MONTHLY_KRW,
  PRICE_REFERRAL_ANNUAL_KRW,
  PRICE_REFERRAL_MONTHLY_KRW,
  ANNUAL_FREE_MONTHS as POLICY_ANNUAL_FREE_MONTHS,
  quotePaidCharge,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  PRICE_PERSONAL_PAID_MONTHLY_KRW,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_SPACE_WORLD_MONTHLY_KRW,
  type ChargeQuoteInput
} from "./vluePricingPolicy2026.js";
import {
  MAX_FAMILY_MEMBERS,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW
} from "./vlueLaunchPricingPolicy.js";

export const PAID_LIST_PRICE_MONTHLY_KRW = PRICE_LIST_MONTHLY_KRW;
/** @deprecated 연간 결제 없음 — 표시용 */
export const PAID_LIST_PRICE_ANNUAL_KRW = PRICE_LIST_MONTHLY_KRW * 12;
export const ANNUAL_FREE_MONTHS = POLICY_ANNUAL_FREE_MONTHS;

/** @deprecated 추천인 요금 할인 제거 */
export const REFERRAL_DISCOUNT_RATE = 0;
export const SLIDING_DISCOUNT_RATE = 0;
export const PROMO_BENEFIT_MONTHS = 12;
export const REJOIN_REFERRAL_PENALTY_MONTHS = 6;
export const REFERRAL_LOCK_MONTHS = 3;
export const SLIDING_RENEWAL_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
export const SLIDING_RENEWAL_SUPPLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
export const PROMO_SUPPLY_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;

export const PAID_EVENT_MONTHLY_KRW = PRICE_MOBILE_PROMO_MONTHLY_KRW;
export const PAID_EVENT_ANNUAL_KRW = PRICE_MOBILE_PROMO_ANNUAL_KRW;
export const PAID_REFERRAL_MONTHLY_KRW = PRICE_REFERRAL_MONTHLY_KRW;
export const PAID_REFERRAL_ANNUAL_KRW = PRICE_REFERRAL_ANNUAL_KRW;

/** @deprecated */
export const PAID_MONTHLY_DISCOUNTED_KRW = PAID_EVENT_MONTHLY_KRW;
/** @deprecated */
export const PAID_ANNUAL_DISCOUNTED_KRW = PAID_EVENT_ANNUAL_KRW;

export const PERIOD_EXPIRY_NOTICE_KO = PERIOD_EXPIRY_BENEFIT_NOTICE_KO;
/** 개인 DCC 본체 */
export const PERSONAL_DCC_MONTHLY_KRW = PRICE_PERSONAL_DCC_MONTHLY_KRW;
/** @deprecated DCC는 본체에 포함 — 호환 별칭 */
export const DCC_ADDON_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const OFFICIAL_ORG_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
export const FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW = PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW;
export const SPACE_WORLD_MONTHLY_KRW = PRICE_SPACE_WORLD_MONTHLY_KRW;
export { MAX_FAMILY_MEMBERS };

export type MembershipKind = "free" | "paid" | "b2b";
export type PaidBillingCycle = "monthly" | "annual";

export function isB2bMembershipKind(raw: string | undefined | null): boolean {
  return String(raw || "").toLowerCase() === "b2b";
}

export function isPaidMembershipKind(raw: string | undefined | null): boolean {
  const k = String(raw || "free").toLowerCase();
  return k === "paid" || k === "standard" || k === "premium";
}

export function isBillableMembershipKind(raw: string | undefined | null): boolean {
  return isPaidMembershipKind(raw) || isB2bMembershipKind(raw);
}

export function normalizeMembershipKind(raw: string | undefined | null): MembershipKind {
  const k = String(raw || "free").toLowerCase();
  if (isB2bMembershipKind(k)) return "b2b";
  if (isPaidMembershipKind(k)) return "paid";
  return "free";
}

export function paidListAmountKrw(cycle: PaidBillingCycle): number {
  void cycle;
  return PAID_LIST_PRICE_MONTHLY_KRW;
}

/**
 * 청구액 — 추천인 할인 없음. annual 요청도 월 요금 반환(연간 결제 미지원).
 */
export function paidChargeAmountKrw(
  cycle: PaidBillingCycle,
  isDiscountedOrOpts?: boolean | Partial<ChargeQuoteInput>
): number {
  void cycle;
  if (typeof isDiscountedOrOpts === "object" && isDiscountedOrOpts) {
    return quotePaidCharge({
      cycle: "monthly",
      isFirstJoin: Boolean(isDiscountedOrOpts.isFirstJoin),
      hasReferrerCode: Boolean(isDiscountedOrOpts.hasReferrerCode),
      isExtensionLine: Boolean(isDiscountedOrOpts.isExtensionLine),
      withDccAddon: Boolean(isDiscountedOrOpts.withDccAddon),
      launchKind: isDiscountedOrOpts.launchKind,
      adminCompApproved: Boolean(isDiscountedOrOpts.adminCompApproved)
    }).amountKrw;
  }
  return PAID_EVENT_MONTHLY_KRW;
}

export { quotePaidCharge };
export type { ChargeQuoteInput };

/** @deprecated 개인 콤보 → DCC 추가로 대체 */
export const PERSONAL_COMBO_ADDON_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const PERSONAL_COMBO_ADDON_ANNUAL_KRW = PRICE_DCC_ADDON_MONTHLY_KRW * 12;

export function personalComboAddonAmountKrw(cycle: PaidBillingCycle): number {
  void cycle;
  return PERSONAL_COMBO_ADDON_MONTHLY_KRW;
}
