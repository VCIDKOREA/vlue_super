/**
 * VLUÉ 정식 출시 요금제·추가상품·광고/배너 정책 (VAT 포함, 월 정기결제만)
 * — SPACE WORLD / VLU 포인트 제외
 * — 추천인 요금 할인 없음 (추천 관계 저장만)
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
  | "personal_paid"
  | "dcc_addon"
  | "official_org";

export const PRICE_FREE_MONTHLY_KRW = 0;
/** 개인 유료 */
export const PRICE_PERSONAL_PAID_MONTHLY_KRW = 2_200;
/** DCC 추가 옵션 / 기존 유료회원 추가결제 상품 */
export const PRICE_DCC_ADDON_MONTHLY_KRW = 1_100;
/** 공식계정 */
export const PRICE_OFFICIAL_ORG_MONTHLY_KRW = 14_100;

/** 개인 유료 + DCC 옵션 동시 선택 시 합산 */
export const PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW =
  PRICE_PERSONAL_PAID_MONTHLY_KRW + PRICE_DCC_ADDON_MONTHLY_KRW;

export const VAT_INCLUDED = true;

export const REFERRAL_HELP_TOOLTIP_KO =
  "추천인 입력 시 추후 업데이트 콘텐츠 관련 부분 혜택 제공";

export type LaunchPlanDefinition = {
  sku: LaunchPlanSku;
  labelKo: string;
  monthlyKrw: number;
  /** 요금제 선택 시 옵션인지, 별도 추가결제 상품인지 */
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
  };
  descriptionKo: string;
};

export const LAUNCH_PLANS: Record<LaunchPlanSku, LaunchPlanDefinition> = {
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
      officialBadge: false
    },
    descriptionKo:
      "블루 쇼케이스 · VLUE SOUND BGM 제공. 띠배너·보상형 광고 노출."
  },
  personal_paid: {
    sku: "personal_paid",
    labelKo: "개인 유료",
    monthlyKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    purchaseKind: "plan",
    features: ["basic", "protection", "showcase_auto_unlock", "bgm_no_ads"],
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
      officialBadge: false
    },
    descriptionKo:
      "기본·보호 기능. 쇼케이스 자동 해금 및 BGM 설정에 광고 없음. 띠배너 광고는 노출."
  },
  dcc_addon: {
    sku: "dcc_addon",
    labelKo: "DCC 추가",
    monthlyKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
    purchaseKind: "plan_option",
    features: ["digital_cert_card"],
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
      dccIncluded: true,
      officialBadge: false
    },
    descriptionKo:
      "요금제 선택 시 추가 옵션, 또는 기존 2,200원 회원의 별도 추가결제 상품(중복 결제 방지·이용 기간 연동)."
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
      officialBadge: true
    },
    descriptionKo:
      "기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직. 공식 계정 관리페이지·배지·DCC·커스텀 배너·외부 링크. 지자체·복지기관 무상 지원은 관리자 승인 시 0원."
  }
};

export type LaunchChargeKind =
  | "free"
  | "personal_paid"
  | "personal_paid_with_dcc"
  | "dcc_addon_only"
  | "official_org"
  | "official_org_comp";

export type LaunchChargeQuoteInput = {
  kind: LaunchChargeKind;
  /** 관리자 승인 무상 지원(지자체·복지기관) */
  adminCompApproved?: boolean;
};

export type LaunchChargeQuote = {
  amountKrw: number;
  listPriceKrw: number;
  kind: LaunchChargeKind;
  includesDcc: boolean;
  referralDiscountApplied: false;
  periodDays: number;
  expiryNoticeKo: string;
};

export function quoteLaunchCharge(input: LaunchChargeQuoteInput): LaunchChargeQuote {
  const expiryNoticeKo = PERIOD_EXPIRY_BENEFIT_NOTICE_KO;
  const periodDays = BILLING_CYCLE_UNIT_DAYS;

  if (input.kind === "free") {
    return {
      amountKrw: 0,
      listPriceKrw: 0,
      kind: "free",
      includesDcc: false,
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
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  if (input.kind === "dcc_addon_only") {
    return {
      amountKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
      listPriceKrw: PRICE_DCC_ADDON_MONTHLY_KRW,
      kind: "dcc_addon_only",
      includesDcc: true,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  if (input.kind === "personal_paid_with_dcc") {
    return {
      amountKrw: PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW,
      listPriceKrw: PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW,
      kind: "personal_paid_with_dcc",
      includesDcc: true,
      referralDiscountApplied: false,
      periodDays,
      expiryNoticeKo
    };
  }

  return {
    amountKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    listPriceKrw: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    kind: "personal_paid",
    includesDcc: false,
    referralDiscountApplied: false,
    periodDays,
    expiryNoticeKo
  };
}

/** 허용 결제 금액(월) — PG 검증용 */
export const ALLOWED_MONTHLY_CHARGE_KRW = new Set([
  PRICE_PERSONAL_PAID_MONTHLY_KRW,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  0
]);

/**
 * 공식 계정 띠배너 — 발신/수신 분기
 * - 발신(outbound): 수신자 화면에는 공식 계정이 설정한 커스텀 배너 송출
 * - 수신(inbound) + 발신자가 일반 회원: 공식 소속 본인 화면에는 구글 띠배너
 */
export type StripBannerCallContext = {
  /** 배너를 보는 사람이 공식계정 요금제인지 */
  viewerIsOfficial: boolean;
  /** 상대방이 공식 계정인지 */
  peerIsOfficial: boolean;
  /** 현재 기기의 통화 방향 */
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
    return {
      mode: "custom_official",
      reason: "official_outbound_to_peer"
    };
  }
  if (ctx.callDirection === "inbound" && ctx.viewerIsOfficial && !ctx.peerIsOfficial) {
    return {
      mode: "google_strip",
      reason: "official_inbound_from_regular"
    };
  }
  if (ctx.callDirection === "inbound" && !ctx.viewerIsOfficial && ctx.peerIsOfficial) {
    return {
      mode: "custom_official",
      reason: "regular_inbound_from_official"
    };
  }
  if (ctx.viewerIsOfficial) {
    return { mode: "google_strip", reason: "official_default_strip" };
  }
  return { mode: "google_strip", reason: "non_official_strip" };
}

/** 레거시 SKU 매핑 (pricing_config.json 호환) */
export const LEGACY_SKU_TO_LAUNCH: Record<string, LaunchPlanSku> = {
  soho_activity: "personal_paid",
  soho_broadcast_addon: "dcc_addon",
  b2b_full_package: "official_org",
  free: "free",
  personal_paid: "personal_paid",
  dcc_addon: "dcc_addon",
  official_org: "official_org"
};
