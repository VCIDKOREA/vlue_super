/**
 * 웹 마케팅 요금제 — 무료 / 개인유료 / DCC추가 / 공식계정
 */
import {
  MEMBERSHIP_BENEFIT_ROWS,
  MEMBERSHIP_PLAN_DETAILS,
  FAMILY_PROTECTION_SUMMARY_SHORT,
  B2B_ENTERPRISE_SUMMARY_SHORT,
} from '../../../lib/membershipBenefits.js';
import {
  PAID_EVENT_MONTHLY_KRW,
  PAID_LAUNCH_DISCOUNT_NOTE,
  PAID_MEMBERSHIP_SUBLINE,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  REFERRAL_HELP_TOOLTIP_KO,
  EXTENSION_LINE_MONTHLY_KRW,
  EXTENSION_LINE_MEMBERSHIP_SUBLINE,
  MULTI_PROFILE_ADDON_FEATURES,
  MULTI_PROFILE_ADDON_MEMBERSHIP_SUBLINE,
  b2bPlanDescription,
} from '../../../lib/membershipBm.js';

export type ServiceAccordionItem = {
  id: string;
  title: string;
  summary: string;
  detail: string | string[];
};

export { MEMBERSHIP_BENEFIT_ROWS, MEMBERSHIP_PLAN_DETAILS };

/** 마케팅 PricingPage · mockData용 카드 */
export const MARKETING_PRICING_TIERS = [
  {
    id: 'free',
    name: '무료',
    price: 0,
    listPrice: null as number | null,
    period: '무료',
    description: MEMBERSHIP_PLAN_DETAILS.free.headline,
    color: 'gray' as const,
    features: MEMBERSHIP_PLAN_DETAILS.free.bullets,
  },
  {
    id: 'paid',
    name: '개인 유료',
    price: PAID_EVENT_MONTHLY_KRW,
    listPrice: null as number | null,
    period: '월',
    description: `${MEMBERSHIP_PLAN_DETAILS.paid.headline} · ${PAID_MEMBERSHIP_SUBLINE}`,
    color: 'blue' as const,
    recommended: true,
    features: MEMBERSHIP_PLAN_DETAILS.paid.bullets,
    priceNote: PAID_LAUNCH_DISCOUNT_NOTE,
    promoBadge: '월 2,200원',
  },
  {
    id: 'dcc_addon',
    name: 'DCC 추가',
    price: PRICE_DCC_ADDON_MONTHLY_KRW,
    listPrice: null as number | null,
    period: '월',
    description: EXTENSION_LINE_MEMBERSHIP_SUBLINE,
    color: 'purple' as const,
    features: [
      '개인 유료와 장바구니 동시결제(월 3,300원) 가능',
      '이용 중 추가 시 별도 결제일·별도 정기결제',
      '단독 가입 불가 · 중복 결제 방지',
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    ],
    priceNote: `월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString('ko-KR')}원`,
  },
  {
    id: 'b2b',
    name: '공식계정',
    price: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    listPrice: null as number | null,
    period: '월',
    description: b2bPlanDescription(),
    color: 'gold' as const,
    features: MEMBERSHIP_PLAN_DETAILS.b2b.bullets,
    priceNote: `월 ${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString('ko-KR')}원 · ${B2B_ENTERPRISE_SUMMARY_SHORT}`,
    promoBadge: '공식계정',
  },
];

/** @deprecated 구 import 호환 */
export const VLUER_REFERRAL_GRADES = [] as const;

/** 서비스소개 — 요금제 아코디언 */
export const MEMBERSHIP_PRICING_FEATURES: ServiceAccordionItem[] = [
  {
    id: 'plan-free',
    title: '무료 — 0원',
    summary: MEMBERSHIP_PLAN_DETAILS.free.headline,
    detail: MEMBERSHIP_PLAN_DETAILS.free.bullets,
  },
  {
    id: 'plan-paid',
    title: '개인 유료 — 월 2,200원',
    summary: `${MEMBERSHIP_PLAN_DETAILS.paid.headline} · ${PAID_MEMBERSHIP_SUBLINE}`,
    detail: [
      ...MEMBERSHIP_PLAN_DETAILS.paid.bullets,
      `가족보호: ${FAMILY_PROTECTION_SUMMARY_SHORT}`,
      REFERRAL_HELP_TOOLTIP_KO,
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    ],
  },
  {
    id: 'plan-dcc',
    title: 'DCC 추가 — 월 1,100원',
    summary: EXTENSION_LINE_MEMBERSHIP_SUBLINE,
    detail: [
      `월 ${EXTENSION_LINE_MONTHLY_KRW.toLocaleString('ko-KR')}원 · 단독 가입 불가`,
      '장바구니 동시결제 또는 이용 중 별도 결제일 추가결제',
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    ],
  },
  {
    id: 'plan-b2b',
    title: '공식계정 — 월 14,100원',
    summary: MEMBERSHIP_PLAN_DETAILS.b2b.headline,
    detail: MEMBERSHIP_PLAN_DETAILS.b2b.bullets,
  },
  {
    id: 'plan-multi-profile',
    title: 'DCC 추가 (옵션)',
    summary: MULTI_PROFILE_ADDON_MEMBERSHIP_SUBLINE,
    detail: MULTI_PROFILE_ADDON_FEATURES,
  },
  {
    id: 'plan-compare',
    title: '무료 · 개인유료 · 공식계정 혜택 비교표',
    summary: '통화·쇼케이스·광고·요금 한눈에',
    detail: MEMBERSHIP_BENEFIT_ROWS.map(
      (row) => `${row.label} — 일반: ${row.free} | 유료: ${row.paid} | 공식계정: ${row.b2b}`,
    ),
  },
];
