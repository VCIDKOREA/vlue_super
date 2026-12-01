/**
 * VLUÉ 가격·추천인·파트너 정책
 * — 정식 출시: 월 정기결제만, 추천인 요금 할인 없음 (관계 저장만)
 * — 금액 SoT: vlueLaunchPricingPolicy
 */

import {
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_PERSONAL_PAID_MONTHLY_KRW,
  PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  quoteLaunchCharge,
  type LaunchChargeKind
} from "./vlueLaunchPricingPolicy.js";

/** @deprecated 정식 출시 개인 유료는 2,200원 — 표시용 레거시 정가 별칭 */
export const PRICE_LIST_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
/** 개인 유료 (구 모바일 이벤트 별칭) */
export const PRICE_MOBILE_PROMO_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
/** @deprecated 연간 결제 없음 — 월×12 표시 전용 */
export const PRICE_MOBILE_PROMO_ANNUAL_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
/** @deprecated 추천인 요금 할인 제거 — 개인 유료와 동일 */
export const PRICE_REFERRAL_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
/** @deprecated */
export const PRICE_REFERRAL_ANNUAL_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
/** @deprecated 추천인 요금 할인 제거 */
export const REFERRAL_DISCOUNT_KRW = 0;
/** DCC 추가(구 내선 별칭 일부 경로) */
export const PRICE_EXTENSION_LINE_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const PRICE_EXTENSION_LINE_LIST_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;

export const ANNUAL_FREE_MONTHS = 0;
export const COMMISSION_HOLD_DAYS = 14;

export const EMPLOYEE_COMMISSION_RATE = 0.1;
export const EMPLOYEE_DOWNLINE_OVERRIDE_RATE = 0.03;
export const EXTERNAL_PARTNER_COMMISSION_RATE = 0.07;
export const EXTERNAL_PARTNER_PAYOUT_MONTHS = 12;
export const EXTERNAL_PARTNER_MIN_MONTHLY_REFERRALS = 10;
export const PARTNER_WITHHOLDING_TAX_RATE = 0.033;

export type PartnerProgramType = "EMPLOYEE" | "EXTERNAL_PARTNER";
export type PartnerProgramStatus = "ACTIVE" | "SUSPENDED" | "TERMINATED";

/** 정식 출시는 monthly만 — annual 입력은 monthly로 강제 */
export type PaidBillingCycle = "monthly" | "annual";

export type ChargeQuoteInput = {
  cycle: PaidBillingCycle;
  isFirstJoin: boolean;
  hasReferrerCode: boolean;
  isExtensionLine?: boolean;
  /** 정식 출시 청구 종류 (없으면 개인 유료) */
  launchKind?: LaunchChargeKind;
  withDccAddon?: boolean;
  adminCompApproved?: boolean;
};

export type ChargeQuote = {
  amountKrw: number;
  listPriceKrw: number;
  referralDiscountApplied: boolean;
  tier: "list" | "mobile_promo" | "referral" | "extension_line" | "personal" | "official" | "dcc_addon";
  blockedReferralReason: string | null;
  expiryNoticeKo?: string;
};

/**
 * 결제 금액 산정 — 추천인 요금 할인 없음. 연간 없음(monthly 강제).
 */
export function quotePaidCharge(input: ChargeQuoteInput): ChargeQuote {
  const kind: LaunchChargeKind =
    input.launchKind ||
    (input.isExtensionLine
      ? "dcc_addon_only"
      : input.withDccAddon
        ? "personal_paid_with_dcc"
        : "personal_paid");

  const q = quoteLaunchCharge({
    kind,
    adminCompApproved: input.adminCompApproved
  });

  return {
    amountKrw: q.amountKrw,
    listPriceKrw: q.listPriceKrw,
    referralDiscountApplied: false,
    tier:
      q.kind === "dcc_addon_only"
        ? "dcc_addon"
        : q.kind === "official_org" || q.kind === "official_org_comp"
          ? "official"
          : "personal",
    blockedReferralReason: input.hasReferrerCode ? "referral_discount_removed" : null,
    expiryNoticeKo: q.expiryNoticeKo || PERIOD_EXPIRY_BENEFIT_NOTICE_KO
  };
}

export function partnerCommissionRate(type: PartnerProgramType): number {
  return type === "EMPLOYEE" ? EMPLOYEE_COMMISSION_RATE : EXTERNAL_PARTNER_COMMISSION_RATE;
}

export function addDaysUtc(from: Date, days: number): Date {
  const d = new Date(from.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export const REFERRAL_EVENT_TERMS_KO = [
  "추천인 입력은 선택 사항이며, 전화번호 또는 VLUE 코드로 추천 관계만 저장됩니다. 요금 할인은 적용되지 않습니다.",
  "추천인 입력 시 추후 업데이트 콘텐츠 관련 부분 혜택이 제공될 수 있습니다.",
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  `개인 유료 월 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원 · DCC 추가 월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 공식 기관·기업 월 ${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원(VAT 포함). 연간 결제 없음.`,
  "정직원 인센티브: 추천 성과금은 근로의 대가인 기본 급여와 별개의 비정기적 경영 포상금이며, 근로기준법상 평균임금·퇴직금 산정 대상에서 제외됩니다.",
  "외부 파트너: 독립 계약자로서 수수료는 결제 후 14일 환불 유예가 지난 확정 매출에 한해 발생합니다. 개인은 3.3% 원천징수, 사업자는 세금계산서 발행이 필요합니다."
] as const;

export {
  PRICE_PERSONAL_PAID_MONTHLY_KRW,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW
};
