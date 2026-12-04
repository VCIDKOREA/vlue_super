import {
  formatKrw,
  PAID_EVENT_MONTHLY_KRW,
  PAID_LAUNCH_DISCOUNT_NOTE,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  REFERRAL_HELP_TOOLTIP_KO,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  EXTENSION_LINE_MONTHLY_KRW,
  EXTENSION_LINE_NO_REFERRAL_NOTE,
  B2B_MOBILE_LINE_PRICING_NOTE
} from "./membershipBm.js";

/** 개인 DCC에 관리자 권한 포함 · 대상자는 인당 700원 */
export const FAMILY_PROTECTION_SUMMARY_SHORT = "인당 월 700원 · 최대 6명";
export const FAMILY_PROTECTION_SUMMARY =
  "가족보호: 개인 DCC(월 5,600원)에 관리자 권한이 포함됩니다. 대상자는 인당 월 700원 옵션(최대 6명). 공식계정은 월 14,100원입니다.";
export const FAMILY_PROTECTION_B2B_NOTE =
  "공식계정 회선은 업무 전용입니다. 가족보호는 개인 DCC 계정으로 이용할 수 있습니다.";

/** @deprecated 추천인 요금 할인 제거 */
export const VLUER_REFERRAL_B2B_NOTE = REFERRAL_HELP_TOOLTIP_KO;

/** 공식계정 */
export const B2B_ENTERPRISE_SUMMARY_SHORT = `월 ${formatKrw(PRICE_OFFICIAL_ORG_MONTHLY_KRW)} · 공식 계정 관리페이지 제공`;
export const B2B_ENTERPRISE_SUMMARY =
  `공식계정: ${B2B_MOBILE_LINE_PRICING_NOTE}. 기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직. 공식 계정 관리페이지·배지·DCC·커스텀 배너·외부 링크. 지자체·복지는 관리자 승인 시 0원. ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`;

/** V1 가입 멤버십 — 혜택 비교 */
export const MEMBERSHIP_BENEFIT_ROWS = [
  { label: "통화·신원 확인", free: "제공", paid: "제공", b2b: "제공" },
  {
    label: "블루 쇼케이스",
    free: "제공",
    paid: "자동 해금(광고 없음)",
    b2b: "자동 해금"
  },
  {
    label: "디지털 인증명함(DCC)",
    free: "—",
    paid: `추가 옵션 월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원`,
    b2b: "포함"
  },
  {
    label: "띠배너 광고",
    free: "노출",
    paid: "노출",
    b2b: "발신 커스텀 / 수신 구글"
  },
  {
    label: "커스텀 배너·외부 링크",
    free: "—",
    paid: "—",
    b2b: "제공"
  },
  { label: "케이스함", free: "제공", paid: "제공", b2b: "제공" },
  {
    label: "VLUE SOUND BGM",
    free: "제공",
    paid: "광고 없음",
    b2b: "광고 없음"
  },
  {
    label: "보상형 광고",
    free: "슬롯 해금에 필요",
    paid: "쇼케이스/BGM 해금 불필요",
    b2b: "불필요"
  },
  { label: "PASS·본인확인", free: "필수", paid: "필수", b2b: "필수" },
  {
    label: "가족보호",
    free: "—",
    paid: "기본·보호 포함",
    b2b: "해당 없음"
  },
  {
    label: "DCC 추가",
    free: "—",
    paid: `월 ${EXTENSION_LINE_MONTHLY_KRW.toLocaleString("ko-KR")}원(${EXTENSION_LINE_NO_REFERRAL_NOTE})`,
    b2b: "본 요금에 포함"
  },
  {
    label: "구독 요금",
    free: "무료",
    paid: `월 ${formatKrw(PAID_EVENT_MONTHLY_KRW)}`,
    b2b: `월 ${formatKrw(PRICE_OFFICIAL_ORG_MONTHLY_KRW)}`
  },
  {
    label: "만료 정책",
    free: PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    paid: PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    b2b: PERIOD_EXPIRY_BENEFIT_NOTICE_KO
  }
];

export const MEMBERSHIP_PLAN_DETAILS = {
  free: {
    headline: "블루 쇼케이스 · VLUE SOUND BGM 제공",
    bullets: [
      "블루 쇼케이스 제공",
      "VLUE SOUND BGM 제공",
      "띠배너 광고 및 보상형 광고 노출",
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ]
  },
  paid: {
    headline: PAID_LAUNCH_DISCOUNT_NOTE,
    bullets: [
      "쇼케이스 자동 해금 · BGM 설정 광고 없음",
      "띠배너 광고는 유료 회원도 노출",
      `DCC는 월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원 추가 옵션`,
      REFERRAL_HELP_TOOLTIP_KO,
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ]
  },
  b2b: {
    headline: "기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직",
    bullets: [
      "공식 계정 관리페이지 제공",
      "공식 배지·DCC·커스텀 배너·외부 링크",
      "발신 시 커스텀 배너 송출 · 수신 시 구글 띠배너",
      "지자체·복지기관 무상 지원은 관리자 승인 시 0원",
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ]
  }
};
