/** API 로컬 — @vlue/shared / data/pricing_config.json 과 동기화 (정식 출시) */

export type PricingPlanSku =
  | "b2b_full_package"
  | "soho_activity"
  | "soho_broadcast_addon"
  | "dcc_addon"
  | "personal_dcc"
  | "family_addon"
  | "space_world"
  | "free";

export type PricingPlanConfig = {
  sku: PricingPlanSku | string;
  label: string;
  monthlyKrw: number;
  annualKrw: number;
  billingUnit: "per_line" | "per_account" | "per_addon" | "per_member" | "per_store" | string;
  minLines?: number;
  platforms: string[];
  features: string[];
  requiresPrimary?: PricingPlanSku | string;
  description: string;
};

export type PricingConfigLegacy = {
  paidListMonthlyKrw: number;
  paidListAnnualKrw: number;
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
  familyAddonPerMemberMonthlyKrw?: number;
  spaceWorldMonthlyKrw?: number;
  officialOrgMonthlyKrw?: number;
  periodExpiryNoticeKo?: string;
  freeTierFeatures?: string[];
  freeTierEmailNote?: string;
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
  version: 3,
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
      description: "블루 쇼케이스 · VLUE SOUND BGM 제공. 띠배너 및 보상형 광고 노출."
    },
    personal_basic: {
      sku: "personal_basic",
      label: "기본",
      monthlyKrw: 2200,
      annualKrw: 26400,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["basic", "protection", "showcase_auto_unlock", "bgm_no_ads", "family_option"],
      description:
        "기본 월 2,200원(VAT 포함). 쇼케이스·BGM 광고 없음. 가족보호 옵션(인당 700원) 선택 가능."
    },
    personal_dcc: {
      sku: "personal_dcc",
      label: "개인 DCC",
      monthlyKrw: 5600,
      annualKrw: 67200,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["basic", "protection_admin", "digital_cert_card", "showcase_auto_unlock", "bgm_no_ads"],
      description:
        "개인 DCC 월 5,600원(VAT 포함). 디지털 신원·신뢰 프로필 + 가족보호 관리자 권한. 연간·일할 없음."
    },
    soho_activity: {
      sku: "soho_activity",
      label: "기본",
      monthlyKrw: 2200,
      annualKrw: 26400,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["basic", "protection", "showcase_auto_unlock", "bgm_no_ads", "family_option"],
      description: "레거시 SKU → 기본 2,200원"
    },
    family_addon: {
      sku: "family_addon",
      label: "가족보호 옵션",
      monthlyKrw: 700,
      annualKrw: 8400,
      billingUnit: "per_member",
      platforms: ["mobile", "web"],
      requiresPrimary: "personal_basic",
      features: ["family_location", "family_sos_alert"],
      description: "대상자 1인당 월 700원. 최대 6명. 기본·개인 DCC 이용 중 추가. 즉시 단건 승인 후 다음 결제일 합산."
    },
    dcc_addon: {
      sku: "dcc_addon",
      label: "개인 DCC(레거시)",
      monthlyKrw: 5600,
      annualKrw: 67200,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["digital_cert_card"],
      description: "레거시 DCC 추가 → 본체 5,600원에 통합"
    },
    soho_broadcast_addon: {
      sku: "soho_broadcast_addon",
      label: "개인 DCC(레거시)",
      monthlyKrw: 5600,
      annualKrw: 67200,
      billingUnit: "per_account",
      platforms: ["mobile", "web"],
      features: ["digital_cert_card"],
      description: "레거시 broadcast SKU → 개인 DCC"
    },
    b2b_full_package: {
      sku: "b2b_full_package",
      label: "공식계정",
      monthlyKrw: 14100,
      annualKrw: 169200,
      billingUnit: "per_line",
      minLines: 1,
      platforms: ["mobile", "web", "pc"],
      features: ["official_badge", "digital_cert_card", "custom_banner", "external_link", "official_admin_page"],
      description:
        "공식계정 월 14,100원(VAT 포함). 지자체·복지기관 무상은 관리자 승인 시 0원."
    },
    space_world: {
      sku: "space_world",
      label: "SPACE WORLD 매장 입점",
      monthlyKrw: 28300,
      annualKrw: 339600,
      billingUnit: "per_store",
      platforms: ["web", "pc"],
      features: ["virtual_showroom", "plaza_search_listing"],
      description:
        "SPACE WORLD 월 28,300원. 가상 쇼룸 + 중앙 안내소 지역 검색. 브랜드 입점은 선택적 비용."
    }
  },
  legacy: {
    paidListMonthlyKrw: 5600,
    paidListAnnualKrw: 67200,
    referralDiscountRate: 0,
    personalComboAddonMonthlyKrw: 5600,
    personalComboAddonAnnualKrw: 67200,
    b2bRepListMonthlyKrw: 14100,
    b2bStaffListMonthlyKrw: 14100,
    mobilePromoMonthlyKrw: 5600,
    mobilePromoAnnualKrw: 67200,
    referralMonthlyKrw: 5600,
    referralAnnualKrw: 67200,
    dccAddonMonthlyKrw: 5600,
    familyAddonPerMemberMonthlyKrw: 700,
    spaceWorldMonthlyKrw: 28300,
    officialOrgMonthlyKrw: 14100,
    periodExpiryNoticeKo: "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다",
    freeTierFeatures: [],
    freeTierEmailNote: ""
  }
};
