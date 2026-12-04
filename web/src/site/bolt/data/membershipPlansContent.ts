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
    name: '개인 DCC',
    price: PAID_EVENT_MONTHLY_KRW,
    listPrice: null as number | null,
    period: '월',
    description: `${MEMBERSHIP_PLAN_DETAILS.paid.headline} · ${PAID_MEMBERSHIP_SUBLINE}`,
    color: 'blue' as const,
    recommended: true,
    features: MEMBERSHIP_PLAN_DETAILS.paid.bullets,
    priceNote: PAID_LAUNCH_DISCOUNT_NOTE,
    promoBadge: '월 5,600원',
  },
  {
    id: 'family_addon',
    name: '가족보호 옵션',
    price: 700,
    listPrice: null as number | null,
    period: '월 · 1인',
    description: EXTENSION_LINE_MEMBERSHIP_SUBLINE,
    color: 'purple' as const,
    features: [
      '대상자 1인당 월 700원 · 최대 6명',
      '즉시 단건 승인 후 오픈 · 다음 결제일 합산 청구',
      '회원 앱 푸시 · 비회원 카톡 공유 링크 + 웹 푸시',
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    ],
    priceNote: '월 700원/인',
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
  {
    id: 'space_world',
    name: 'SPACE WORLD',
    price: 28300,
    listPrice: null as number | null,
    period: '월',
    description: '가상 쇼룸 + 중앙 안내소 지역 검색 노출',
    color: 'green' as const,
    features: [
      '가상 쇼룸 운영',
      '중앙 안내소 지역 검색 노출',
      '브랜드 입점은 선택적 비용',
    ],
    priceNote: '월 28,300원',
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
    title: '개인 DCC — 월 5,600원',
    summary: `${MEMBERSHIP_PLAN_DETAILS.paid.headline} · ${PAID_MEMBERSHIP_SUBLINE}`,
    detail: [
      ...MEMBERSHIP_PLAN_DETAILS.paid.bullets,
      `가족보호 관리자 권한 포함 · 대상자 옵션: ${FAMILY_PROTECTION_SUMMARY_SHORT}`,
      REFERRAL_HELP_TOOLTIP_KO,
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
    ],
  },
  {
    id: 'plan-family',
    title: '가족보호 옵션 — 월 700원/인',
    summary: EXTENSION_LINE_MEMBERSHIP_SUBLINE,
    detail: [
      '대상자 1인당 월 700원 · 최대 6명',
      '즉시 단건 승인 후 오픈 · 다음 결제일부터 5,600+(인원×700) 합산',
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
    id: 'plan-space',
    title: 'SPACE WORLD — 월 28,300원',
    summary: '가상 쇼룸 + 중앙 안내소 지역 검색',
    detail: ['브랜드 입점은 선택적 비용', PERIOD_EXPIRY_BENEFIT_NOTICE_KO],
  },
  {
    id: 'plan-multi-profile',
    title: '개인 DCC (본체)',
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
