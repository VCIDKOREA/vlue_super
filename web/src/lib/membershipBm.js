/** BM 명세 — 정식 출시 요금제 (월 정기결제만 · 추천인 요금 할인 없음) */

import { getPricingConfigSync, pricingNumbers } from "./pricingConfig.js";

function nums() {
  return pricingNumbers();
}

export const PERIOD_EXPIRY_BENEFIT_NOTICE_KO =
  "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다";

export const PRICE_PERSONAL_PAID_MONTHLY_KRW = 2200;
export const PRICE_DCC_ADDON_MONTHLY_KRW = 1100;
export const PRICE_OFFICIAL_ORG_MONTHLY_KRW = 14100;
export const PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW =
  PRICE_PERSONAL_PAID_MONTHLY_KRW + PRICE_DCC_ADDON_MONTHLY_KRW;

export const REFERRAL_HELP_TOOLTIP_KO =
  "추천인 입력 시 추후 업데이트 콘텐츠 관련 부분 혜택 제공";

/** @deprecated → DCC 추가 */
export const PERSONAL_COMBO_ADDON_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const B2B_STAFF_PERSONAL_010_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const PERSONAL_COMBO_ADDON_ANNUAL_KRW = PRICE_DCC_ADDON_MONTHLY_KRW * 12;
export const B2B_SUBORDINATE_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
/** @deprecated → DCC 추가 */
export const SOHO_BROADCAST_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const SOHO_BROADCAST_ANNUAL_KRW = PRICE_DCC_ADDON_MONTHLY_KRW * 12;
export const EXTENSION_LINE_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const EXTENSION_LINE_LIST_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const EXTENSION_LINE_NO_REFERRAL_NOTE = "추천인 요금 할인은 적용되지 않습니다";
export const EXTENSION_LINE_MEMBERSHIP_SUBLINE =
  "개인 유료(월 2,200원) 이용 중 DCC 추가 월 1,100원 · 이용 기간 연동";

export function personalComboPricingNote() {
  return `개인 유료 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원 + DCC 추가 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원`;
}

export const PERSONAL_COMBO_PRICING_NOTE = personalComboPricingNote();

export const PAID_LIST_PRICE_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
export const PAID_LIST_PRICE_ANNUAL_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
export const ANNUAL_FREE_MONTHS = 0;

export const PAID_EVENT_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
export const PAID_EVENT_ANNUAL_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
/** @deprecated 추천인 요금 할인 제거 — 개인 유료와 동일 */
export const PAID_REFERRAL_MONTHLY_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW;
export const PAID_REFERRAL_ANNUAL_KRW = PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
export const B2B_STAFF_EVENT_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
export const B2B_STAFF_REFERRAL_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
export const B2B_STAFF_EVENT_ANNUAL_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW * 12;
export const B2B_STAFF_REFERRAL_ANNUAL_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW * 12;
export const B2B_MOBILE_LINE_PRICING_NOTE = `공식 기관·기업 월 ${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원(VAT 포함) · 연간 결제 없음`;
export const PAID_LAUNCH_DISCOUNT_NOTE = `개인 유료 월 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원(VAT 포함) · DCC 추가 월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원 · ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`;
export const PAID_ANNUAL_BENEFIT_NOTE = "";

export const PAID_MONTHLY_DISCOUNTED_KRW = PAID_EVENT_MONTHLY_KRW;
export const PAID_ANNUAL_DISCOUNTED_KRW = PAID_EVENT_ANNUAL_KRW;

/** @deprecated 추천인 요금 할인 제거 */
export const REFERRAL_DISCOUNT_KRW = 0;
export const REFERRAL_DISCOUNT_RATE = 0;
export const REFERRAL_DISCOUNT_RATE_SLIDING = 0;
export const REFERRAL_BENEFIT_PROMO_MONTHS = 12;
export const PAID_MONTHLY_SLIDING_DISCOUNTED_KRW = PAID_EVENT_MONTHLY_KRW;

export const REFERRAL_FRIEND_DISCOUNT_NOTICE = REFERRAL_HELP_TOOLTIP_KO;
export const REFERRAL_PROMO_DISCOUNT_NOTICE = REFERRAL_HELP_TOOLTIP_KO;
export const REFERRAL_PROMO_SPONSOR_NOTICE = REFERRAL_HELP_TOOLTIP_KO;
export const REFERRAL_DISCOUNT_NOTICE = REFERRAL_HELP_TOOLTIP_KO;
export const REFERRAL_SPONSOR_REWARD_NOTICE =
  "추천 관계는 저장되며, 추후 업데이트 콘텐츠 관련 혜택이 안내됩니다. 요금 할인은 없습니다.";
export const REFERRAL_POST_SIGNUP_NOTICE = REFERRAL_HELP_TOOLTIP_KO;
export const REFERRAL_PROGRAM_NOTICES = [REFERRAL_HELP_TOOLTIP_KO, REFERRAL_SPONSOR_REWARD_NOTICE];

export const ENTERPRISE_REFERRAL_POLICY_NOTE =
  "추천인 입력은 선택이며 요금에 영향을 주지 않습니다. 지자체·복지기관 무상 지원은 관리자 승인 시 0원입니다.";

export const PAID_MEMBERSHIP_SUBLINE = `월 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원 · DCC 추가 +${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원 · ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`;

export const B2B_REP_LIST_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
export const B2B_STAFF_LIST_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;
export const B2B_EVENT_NOTE = "공식 인증·DCC·커스텀 배너";

export const B2B_MEMBERSHIP_SUBLINE = `공식 기관·기업 월 ${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원 · ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`;

export const SOHO_BROADCAST_MEMBERSHIP_SUBLINE =
  "개인 유료에 DCC 추가 옵션 월 +1,100원 · 기존 유료 회원은 별도 추가결제";

export const SOHO_BROADCAST_NO_DISCOUNT_NOTE = "추천인 요금 할인 없음";

export const MULTI_PROFILE_ADDON_MONTHLY_KRW = PRICE_DCC_ADDON_MONTHLY_KRW;
export const MULTI_PROFILE_ADDON_NO_DISCOUNT_NOTE = SOHO_BROADCAST_NO_DISCOUNT_NOTE;
export const MULTI_PROFILE_ADDON_MEMBERSHIP_SUBLINE =
  "DCC 추가 월 +1,100원(개인 유료 이용 기간에 연동 · 중복 결제 방지)";
export const MULTI_PROFILE_ADDON_FEATURES = [
  "개인 유료(월 2,200원)에 붙이는 DCC 추가 옵션",
  "기존 유료 회원은 별도 추가결제 상품으로 구매",
  "이용 기간은 본 요금제 주기와 연동",
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO
];

export const POST_SIGNUP_PAYMENT_NOTICE =
  "회원가입·본인인증이 완료되었습니다. 유료·공식 기관 멤버십은 아래 결제창에서 첫 구독 요금(1개월)을 결제해 주세요.";

export function isB2bMembershipKind(kind) {
  return String(kind || "").toLowerCase() === "b2b";
}

export function isPaidMembershipKind(kind) {
  const k = String(kind || "free").toLowerCase();
  return k === "paid" || k === "standard" || k === "premium";
}

export function isBillableMembershipKind(kind) {
  return isPaidMembershipKind(kind) || isB2bMembershipKind(kind);
}

export function normalizeMembershipKind(raw) {
  const k = String(raw || "free").toLowerCase();
  if (isB2bMembershipKind(k)) return "b2b";
  if (isPaidMembershipKind(k)) return "paid";
  return "free";
}

export function personalComboAmountKrw(_billingCycle) {
  return PRICE_DCC_ADDON_MONTHLY_KRW;
}

export function buildPersonalComboPaymentPreview(_billingCycle = "monthly") {
  const amountKrw = PRICE_DCC_ADDON_MONTHLY_KRW;
  return {
    amountKrw,
    amountLabel: formatKrw(amountKrw),
    badges: ["DCC 추가"],
    detailLine: personalComboPricingNote(),
    compareFrom: formatKrw(PRICE_PERSONAL_PAID_MONTHLY_KRW),
    compareTo: formatKrw(PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW)
  };
}

/** 판매가 — 추천인 할인 없음. withDccAddon 시 합산 */
export function paidAmountKrw(billingCycle, withReferralDiscount, opts = {}) {
  void billingCycle;
  void withReferralDiscount;
  if (opts?.officialOrg) return PRICE_OFFICIAL_ORG_MONTHLY_KRW;
  if (opts?.dccAddonOnly) return PRICE_DCC_ADDON_MONTHLY_KRW;
  if (opts?.withDccAddon) return PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW;
  const n = nums();
  return n.sohoMonthly ?? PRICE_PERSONAL_PAID_MONTHLY_KRW;
}

export function broadcastAddonAmountKrw(_billingCycle) {
  return PRICE_DCC_ADDON_MONTHLY_KRW;
}

export function sohoActivityPlanDescription() {
  return getPricingConfigSync().plans.soho_activity.description;
}

export function sohoBroadcastPlanDescription() {
  return (
    getPricingConfigSync().plans.dcc_addon?.description ||
    getPricingConfigSync().plans.soho_broadcast_addon.description
  );
}

export function b2bPlanDescription() {
  return getPricingConfigSync().plans.b2b_full_package.description;
}

export function annualTwelveMonthListKrw() {
  return PRICE_PERSONAL_PAID_MONTHLY_KRW * 12;
}

/**
 * 예상 결제 UI용 — 추천인 할인 배지 없음
 */
export function buildPaymentPreview(billingCycle, withReferralDiscount, opts = {}) {
  void billingCycle;
  void withReferralDiscount;
  const amountKrw = paidAmountKrw("monthly", false, opts);
  return {
    amountKrw,
    amountLabel: formatKrw(amountKrw),
    badges: opts?.officialOrg
      ? ["공식 기관·기업", "1개월"]
      : opts?.withDccAddon
        ? ["개인 유료", "DCC 추가", "1개월"]
        : opts?.dccAddonOnly
          ? ["DCC 추가결제", "1개월"]
          : ["개인 유료", "1개월"],
    compareFrom: null,
    compareTo: formatKrw(amountKrw),
    detailLine: `${PAID_LAUNCH_DISCOUNT_NOTE}`
  };
}

export function formatKrw(n) {
  return `${Math.max(0, Math.floor(Number(n) || 0)).toLocaleString("ko-KR")}원`;
}
