/**
 * VLUE 정식 출시 요금제·부가옵션·공식/SPACE 정책 (VAT 포함, 월 정기결제)
 * — 개인 DCC 5,600원(가족보호 관리자 권한 포함)
 * — 가족보호 애드온 1인당 700원(최대 6명)
 * — 공식계정 14,100원 · SPACE WORLD 입점 28,300원
 * — 일할 계산(Proration) 없음 · 유료 카카오 알림톡 발송 모델 폐기
 */

/** 결제 채널: 웹 PG(PortOne/KCP) 정기·단건만. 인앱결제 미사용 */
export const BILLING_CHANNEL = "web_pg" as const;
export const BILLING_CYCLE_UNIT_DAYS = 30;
export const BILLING_CYCLE_LABEL_KO = "1개월";
export const PERIOD_EXPIRY_BENEFIT_NOTICE_KO =
  "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다";

/** 요금제 SKU */
export type LaunchPlanSku =
  | "free"
  | "personal_basic"
  | "personal_dcc"
  | "family_addon"
  | "official_org"
  | "space_world"
  /** @deprecated → personal_dcc */
  | "personal_paid"
  /** @deprecated → personal_dcc에 포함 */
  | "dcc_addon";

/** 기본 개인 유료 — 보호·쇼케이스/BGM 광고 없음 · 가족보호 옵션 선택 가능 */
export const PRICE_FREE_MONTHLY_KRW = 0;
export const PRICE_PERSONAL_BASIC_MONTHLY_KRW = 2_200;
/** 개인 DCC — 디지털 신원·신뢰 프로필 + 가족보호 관리자 권한 */
export const PRICE_PERSONAL_DCC_MONTHLY_KRW = 5_600;
/** 기본 개인 유료(2,200) 별칭 */
export const PRICE_PERSONAL_PAID_MONTHLY_KRW = PRICE_PERSONAL_BASIC_MONTHLY_KRW;
/** @deprecated DCC는 본체에 포함 — 호환용으로 본체와 동일 금액 */
export const PRICE_DCC_ADDON_MONTHLY_KRW = PRICE_PERSONAL_DCC_MONTHLY_KRW;
/** 가족보호 옵션 — 대상자 1인당 */
export const PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW = 700;
/** 가족보호 등록 상한(보호 대상 기준, 관리자 제외) */
export const MAX_FAMILY_MEMBERS = 6;
/** 공식계정 */
export const PRICE_OFFICIAL_ORG_MONTHLY_KRW = 14_100;
/** SPACE WORLD 매장 입점 */
export const PRICE_SPACE_WORLD_MONTHLY_KRW = 28_300;
/** 브랜드 입점 — 선택적(견적). 고정 단가 없음 */
export const PRICE_BRAND_STOREFRONT_OPTIONAL = true;

/** @deprecated 개인+DCC 합산 별칭 → 본체 5,600원 */
export const PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW = PRICE_PERSONAL_DCC_MONTHLY_KRW;

export const VAT_INCLUDED = true;

export const REFERRAL_HELP_TOOLTIP_KO =
  "추천인 입력 시 추후 업데이트 콘텐츠 관련 부분 혜택 제공";

/** 잔여 일수 분기 임계값 — 가족 슬롯 추가 UX */
export const FAMILY_SEAT_REMAINING_DAYS_THRESHOLD = 8;

export type LaunchPlanDefinition = {
  sku: LaunchPlanSku;
  labelKo: string;
  monthlyKrw: number;
  purchaseKind: "plan" | "plan_option" | "add_on_product";
  features: string[];
  adPolicy: {
    stripBannerAds: boolean;
    rewardedAdsRequired: boolean;
    customStripBanner: boolean;
    externalLinkBanner: boolean;
  };
  limits: {
    showcaseBaseSlots: number;
    bgmBaseTracks: number;
    showcaseAutoUnlock: boolean;
    bgmNoAds: boolean;
    dccIncluded: boolean;
    officialBadge: boolean;
    familyAdminIncluded: boolean;
    maxFamilyMembers: number;
  };
  descriptionKo: string;
};

export const LAUNCH_PLANS: Record<
  "free" | "personal_basic" | "personal_dcc" | "family_addon" | "official_org" | "space_world",
  LaunchPlanDefinition
> = {
  free: {
    sku: "free",
    labelKo: "무료",
    monthlyKrw: PRICE_FREE_MONTHLY_KRW,
    purchaseKind: "plan",
    features: ["showcase_base", "bgm_base", "rewarded_unlock"],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: true,
      customStripBanner: false,
      externalLinkBanner: false
    },
    limits: {
      showcaseBaseSlots: 1,
      bgmBaseTracks: 1,
      showcaseAutoUnlock: false,
      bgmNoAds: false,
      dccIncluded: false,
      officialBadge: false,
      familyAdminIncluded: false,
      maxFamilyMembers: 0
    },
    descriptionKo:
      "블루 쇼케이스 · VLUE SOUND BGM 제공. 띠배너·보상형 광고 노출."
  },
  personal_basic: {
    sku: "personal_basic",
    labelKo: "기본",
    monthlyKrw: PRICE_PERSONAL_BASIC_MONTHLY_KRW,
    purchaseKind: "plan",
    features: ["basic", "protection", "showcase_auto_unlock", "bgm_no_ads", "family_option"],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: false,
      customStripBanner: false,
      externalLinkBanner: false
    },
    limits: {
      showcaseBaseSlots: 5,
      bgmBaseTracks: 5,
      showcaseAutoUnlock: true,
      bgmNoAds: true,
      dccIncluded: false,
      officialBadge: false,
      familyAdminIncluded: true,
      maxFamilyMembers: MAX_FAMILY_MEMBERS
    },
    descriptionKo:
      "기본·보호 기능. 쇼케이스·BGM 광고 없음. 가족보호 옵션(인당 월 700원) 선택 가능."
  },
  personal_dcc: {
    sku: "personal_dcc",
    labelKo: "개인 DCC",
    monthlyKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    purchaseKind: "plan",
    features: [
      "basic",
      "protection_admin",
      "digital_cert_card",
      "showcase_auto_unlock",
      "bgm_no_ads"
    ],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: false,
      customStripBanner: false,
      externalLinkBanner: false
    },
    limits: {
      showcaseBaseSlots: 5,
      bgmBaseTracks: 5,
      showcaseAutoUnlock: true,
      bgmNoAds: true,
      dccIncluded: true,
      officialBadge: false,
      familyAdminIncluded: true,
      maxFamilyMembers: MAX_FAMILY_MEMBERS
    },
    descriptionKo:
      "디지털 신원 인증·신뢰 프로필(DCC). 가족보호 관리자 기본 권한 포함. 가족 대상자는 인당 월 700원 옵션으로 추가."
  },
  family_addon: {
    sku: "family_addon",
    labelKo: "가족보호 옵션",
    monthlyKrw: PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
    purchaseKind: "add_on_product",
    features: ["family_location", "family_sos_alert"],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: false,
      customStripBanner: false,
      externalLinkBanner: false
    },
    limits: {
      showcaseBaseSlots: 0,
      bgmBaseTracks: 0,
      showcaseAutoUnlock: false,
      bgmNoAds: false,
      dccIncluded: false,
      officialBadge: false,
      familyAdminIncluded: false,
      maxFamilyMembers: MAX_FAMILY_MEMBERS
    },
    descriptionKo:
      "대상자 1인당 월 700원. 실시간 위치·위급 알림. 기본·개인 DCC 이용 중 추가 가능(최대 6명)."
  },
  official_org: {
    sku: "official_org",
    labelKo: "공식계정",
    monthlyKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    purchaseKind: "plan",
    features: [
      "official_badge",
      "digital_cert_card",
      "custom_banner",
      "external_link"
    ],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: false,
      customStripBanner: true,
      externalLinkBanner: true
    },
    limits: {
      showcaseBaseSlots: 5,
      bgmBaseTracks: 5,
      showcaseAutoUnlock: true,
      bgmNoAds: true,
      dccIncluded: true,
      officialBadge: true,
      familyAdminIncluded: false,
      maxFamilyMembers: 0
    },
    descriptionKo:
      "기관 · 기업 · 단체 · 사업자 등 공식계정. 관리 콘솔·배지·DCC·커스텀 배너. 지자체·복지기관 무상은 관리자 승인 시 0원."
  },
  space_world: {
    sku: "space_world",
    labelKo: "SPACE WORLD 매장 입점",
    monthlyKrw: PRICE_SPACE_WORLD_MONTHLY_KRW,
    purchaseKind: "plan",
    features: ["virtual_showroom", "plaza_search_listing"],
    adPolicy: {
      stripBannerAds: true,
      rewardedAdsRequired: false,
      customStripBanner: false,
      externalLinkBanner: true
    },
    limits: {
      showcaseBaseSlots: 5,
      bgmBaseTracks: 5,
      showcaseAutoUnlock: true,
      bgmNoAds: true,
      dccIncluded: false,
      officialBadge: false,
      familyAdminIncluded: false,
      maxFamilyMembers: 0
    },
    descriptionKo:
      "가상 쇼룸 + 중앙 안내소 지역 검색 노출. 광장 간판은 본사·독립 브랜드 중심. 브랜드 입점은 선택적 비용."
  }
};

export type LaunchChargeKind =
  | "free"
  | "personal_dcc"
  | "personal_paid"
  | "personal_paid_with_dcc"
  | "dcc_addon_only"
  | "family_addon"
  | "official_org"
  | "official_org_comp"
  | "space_world";

export type LaunchChargeQuoteInput = {
  kind: LaunchChargeKind;
  adminCompApproved?: boolean;
  /** 가족보호 애드온 인원 수 (1~MAX_FAMILY_MEMBERS) */
  familySeatCount?: number;
};

export type LaunchChargeQuote = {
  amountKrw: number;
  listPriceKrw: number;
  kind: LaunchChargeKind;
  includesDcc: boolean;
  familySeatCount: number;
  referralDiscountApplied: false;
  periodDays: number;
  expiryNoticeKo: string;
};

export function quoteFamilyAddonChargeKrw(seatCount: number): number {
  const n = Math.max(0, Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(seatCount) || 0)));
  return n * PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW;
}

/** 정기결제 합산: 개인 DCC + 활성 가족 슬롯 */
export function quoteCombinedPersonalBillingKrw(activeFamilySeats: number): number {
  return PRICE_PERSONAL_DCC_MONTHLY_KRW + quoteFamilyAddonChargeKrw(activeFamilySeats);
}

/** 정기결제 합산: 기본(2,200) + 활성 가족 슬롯 */
export function quoteCombinedBasicBillingKrw(activeFamilySeats: number): number {
  return PRICE_PERSONAL_BASIC_MONTHLY_KRW + quoteFamilyAddonChargeKrw(activeFamilySeats);
}

export function quoteLaunchCharge(input: LaunchChargeQuoteInput): LaunchChargeQuote {
  const expiryNoticeKo = PERIOD_EXPIRY_BENEFIT_NOTICE_KO;
  const periodDays = BILLING_CYCLE_UNIT_DAYS;
  const familySeatCount = Math.max(
    0,
    Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(input.familySeatCount) || 0))
  );

  if (input.kind === "free") {
    return {
      amountKrw: 0,
      listPriceKrw: 0,
      kind: "free",
      includesDcc: false,
      familySeatCount: 0,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  if (input.kind === "official_org" || input.kind === "official_org_comp") {
    const comp = Boolean(input.adminCompApproved) || input.kind === "official_org_comp";
    return {
      amountKrw: comp ? 0 : PRICE_OFFICIAL_ORG_MONTHLY_KRW,
      listPriceKrw: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
      kind: comp ? "official_org_comp" : "official_org",
      includesDcc: true,
      familySeatCount: 0,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  if (input.kind === "space_world") {
    return {
      amountKrw: PRICE_SPACE_WORLD_MONTHLY_KRW,
      listPriceKrw: PRICE_SPACE_WORLD_MONTHLY_KRW,
      kind: "space_world",
      includesDcc: false,
      familySeatCount: 0,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  if (input.kind === "family_addon") {
    const amountKrw = quoteFamilyAddonChargeKrw(familySeatCount || 1);
    return {
      amountKrw,
      listPriceKrw: amountKrw,
      kind: "family_addon",
      includesDcc: false,
      familySeatCount: familySeatCount || 1,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  /* personal_dcc · 레거시 personal_paid / with_dcc / dcc_addon_only → 본체 5,600 */
  return {
    amountKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    listPriceKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    kind: "personal_dcc",
    includesDcc: true,
    familySeatCount: 0,
    referralDiscountApplied: false,
    periodDays,
    expiryNoticeKo
  };
}

/** 허용 결제 금액(월) — PG 검증용. 가족 애드온은 700×N(1~6) */
export const ALLOWED_MONTHLY_CHARGE_KRW = new Set<number>([
  PRICE_PERSONAL_BASIC_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_SPACE_WORLD_MONTHLY_KRW,
  0,
  ...Array.from({ length: MAX_FAMILY_MEMBERS }, (_, i) =>
    PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW * (i + 1)
  ),
  /* 합산 정기결제: 2200 + 700×N */
  ...Array.from({ length: MAX_FAMILY_MEMBERS + 1 }, (_, i) =>
    quoteCombinedBasicBillingKrw(i)
  ),
  /* 합산 정기결제: 5600 + 700×N */
  ...Array.from({ length: MAX_FAMILY_MEMBERS + 1 }, (_, i) =>
    quoteCombinedPersonalBillingKrw(i)
  )
]);

export function isAllowedMonthlyChargeKrw(amount: number): boolean {
  return ALLOWED_MONTHLY_CHARGE_KRW.has(Math.floor(Number(amount) || 0));
}

/**
 * 공식 계정 띠배너 — 발신/수신 분기
 */
export type StripBannerCallContext = {
  viewerIsOfficial: boolean;
  peerIsOfficial: boolean;
  callDirection: "outbound" | "inbound" | "idle";
};

export type StripBannerResolveResult = {
  mode: "custom_official" | "google_strip" | "none";
  reason: string;
};

export function resolveOfficialStripBanner(
  ctx: StripBannerCallContext
): StripBannerResolveResult {
  if (ctx.callDirection === "outbound" && ctx.viewerIsOfficial) {
    return { mode: "custom_official", reason: "official_outbound_to_peer" };
  }
  if (ctx.callDirection === "inbound" && ctx.viewerIsOfficial && !ctx.peerIsOfficial) {
    return { mode: "google_strip", reason: "official_inbound_from_regular" };
  }
  if (ctx.callDirection === "inbound" && !ctx.viewerIsOfficial && ctx.peerIsOfficial) {
    return { mode: "custom_official", reason: "regular_inbound_from_official" };
  }
  if (ctx.viewerIsOfficial) {
    return { mode: "google_strip", reason: "official_default_strip" };
  }
  return { mode: "google_strip", reason: "non_official_strip" };
}

/** 레거시 SKU 매핑 (pricing_config.json 호환) */
export const LEGACY_SKU_TO_LAUNCH: Record<string, keyof typeof LAUNCH_PLANS> = {
  soho_activity: "personal_dcc",
  soho_broadcast_addon: "personal_dcc",
  b2b_full_package: "official_org",
  free: "free",
  personal_paid: "personal_dcc",
  personal_dcc: "personal_dcc",
  dcc_addon: "personal_dcc",
  family_addon: "family_addon",
  official_org: "official_org",
  space_world: "space_world"
};
