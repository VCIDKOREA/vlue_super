import {
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_PERSONAL_PAID_MONTHLY_KRW
} from "../membership/vlueLaunchPricingPolicy.js";

export type PricingPlanSku =
  | "b2b_full_package"
  | "soho_activity"
  | "soho_broadcast_addon"
  | "dcc_addon"
  | "free";

export type PricingPlanConfig = {
  sku: PricingPlanSku;
  label: string;
  monthlyKrw: number;
  /** @deprecated 연간 결제 없음 — 호환용(월×12) */
  annualKrw: number;
  billingUnit: "per_line" | "per_account" | "per_addon";
  minLines?: number;
  platforms: string[];
  features: string[];
  requiresPrimary?: PricingPlanSku;
  description: string;
};

export type PricingConfigLegacy = {
  paidListMonthlyKrw: number;
  paidListAnnualKrw: number;
  /** @deprecated 항상 0 */
  referralDiscountRate: number;
  personalComboAddonMonthlyKrw: number;
  personalComboAddonAnnualKrw?: number;
  b2bRepListMonthlyKrw?: number;
  b2bStaffListMonthlyKrw?: number;
  mobilePromoMonthlyKrw?: number;
  mobilePromoAnnualKrw?: number;
  referralMonthlyKrw?: number;
  referralAnnualKrw?: number;
  dccAddonMonthlyKrw?: number;
  officialOrgMonthlyKrw?: number;
  periodExpiryNoticeKo?: string;
};

export type PricingConfigFile = {
  version: number;
  vatIncluded: boolean;
  currency: "KRW";
  updatedAt: string;
  updatedBy: string;
  plans: Record<string, PricingPlanConfig>;
  legacy: PricingConfigLegacy;
};

export const DEFAULT_PRICING_CONFIG: PricingConfigFile = {
  version: 2,
  vatIncluded: true,
  currency: "KRW",
  updatedAt: new Date(0).toISOString(),
  updatedBy: "system",
  plans: {
    free: {
      sku: "free",
      label: "무료",
      monthlyKrw: 0,
      annualKrw: 0,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["showcase_base", "bgm_base", "rewarded_unlock", "strip_banner_ads"],
      description:
        "블루 쇼케이스 · VLUE SOUND BGM 제공. 띠배너·보상형 광고 노출. " +
        PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    },
    soho_activity: {
      sku: "soho_activity",
      label: "개인 유료",
      monthlyKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
      annualKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW * 12,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["basic", "protection", "showcase_auto_unlock", "bgm_no_ads", "strip_banner_ads"],
      description:
        `개인 유료 월 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원(VAT 포함). 쇼케이스 자동 해금·BGM 광고 없음. 띠배너 광고는 노출. 연간 결제 없음. ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`
    },
    dcc_addon: {
      sku: "dcc_addon",
      label: "DCC 추가",
      monthlyKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
      annualKrw: PRICE_DCC_ADDON_MONTHLY_KRW * 12,
      billingUnit: "per_addon",
      platforms: ["mobile", "web"],
      requiresPrimary: "soho_activity",
      features: ["digital_cert_card"],
      description:
        `DCC 추가 월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원. 요금제 선택 시 옵션 또는 기존 개인 유료 회원의 별도 추가결제. ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`
    },
    soho_broadcast_addon: {
      sku: "soho_broadcast_addon",
      label: "DCC 추가(레거시 SKU)",
      monthlyKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
      annualKrw: PRICE_DCC_ADDON_MONTHLY_KRW * 12,
      billingUnit: "per_addon",
      platforms: ["mobile", "web"],
      requiresPrimary: "soho_activity",
      features: ["digital_cert_card"],
      description:
        `레거시 SKU — DCC 추가와 동일(월 ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원).`
    },
    b2b_full_package: {
      sku: "b2b_full_package",
      label: "공식계정",
      monthlyKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
      annualKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW * 12,
      billingUnit: "per_line",
      minLines: 1,
      platforms: ["mobile", "web", "pc"],
      features: [
        "official_badge",
        "digital_cert_card",
        "custom_banner",
        "external_link",
        "official_admin_page"
      ],
      description:
        `공식계정 월 ${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원(VAT 포함). 기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직. 공식 계정 관리페이지·배지·DCC·커스텀 배너·외부 링크. 지자체·복지기관 무상 지원은 관리자 승인 시 0원. ${PERIOD_EXPIRY_BENEFIT_NOTICE_KO}`
    }
  },
  legacy: {
    paidListMonthlyKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    paidListAnnualKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW * 12,
    referralDiscountRate: 0,
    personalComboAddonMonthlyKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
    personalComboAddonAnnualKrw: PRICE_DCC_ADDON_MONTHLY_KRW * 12,
    b2bRepListMonthlyKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    b2bStaffListMonthlyKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    mobilePromoMonthlyKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    mobilePromoAnnualKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW * 12,
    referralMonthlyKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    referralAnnualKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW * 12,
    dccAddonMonthlyKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
    officialOrgMonthlyKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    periodExpiryNoticeKo: PERIOD_EXPIRY_BENEFIT_NOTICE_KO
  }
};

export function planAmountKrw(
  plan: PricingPlanConfig,
  cycle: "monthly" | "annual" = "monthly"
): number {
  void cycle;
  return plan.monthlyKrw;
}
