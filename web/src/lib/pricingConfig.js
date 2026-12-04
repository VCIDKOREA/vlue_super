/** 요금제 중앙 설정 — API /api/pricing/config 와 동기화 (정식 출시) */

import { apiUrl } from "./apiBase.js";

const DEFAULT = {
  version: 2,
  vatIncluded: true,
  currency: "KRW",
  plans: {
    free: {
      sku: "free",
      label: "무료",
      monthlyKrw: 0,
      annualKrw: 0,
      description:
        "블루 쇼케이스 · VLUE SOUND BGM 제공. 띠배너·보상형 광고 노출. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
    },
    b2b_full_package: {
      sku: "b2b_full_package",
      label: "공식계정",
      monthlyKrw: 14100,
      annualKrw: 169200,
      listMonthlyKrw: 14100,
      description:
        "공식계정 월 14,100원(VAT 포함). 기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직. 공식 계정 관리페이지·배지·DCC·커스텀 배너·외부 링크. 지자체·복지기관 무상 지원은 관리자 승인 시 0원. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
    },
    personal_basic: {
      sku: "personal_basic",
      label: "기본",
      monthlyKrw: 2200,
      annualKrw: 26400,
      listMonthlyKrw: 2200,
      description:
        "기본 월 2,200원(VAT 포함). 쇼케이스·BGM 광고 없음. 가족보호 옵션(인당 700원) 선택 가능."
    },
    personal_dcc: {
      sku: "personal_dcc",
      label: "개인 DCC",
      monthlyKrw: 5600,
      annualKrw: 67200,
      listMonthlyKrw: 5600,
      description:
        "개인 DCC 월 5,600원(VAT 포함). 디지털 신원·가족보호 관리자 권한. 연간·일할 없음."
    },
    soho_activity: {
      sku: "soho_activity",
      label: "기본",
      monthlyKrw: 2200,
      annualKrw: 26400,
      listMonthlyKrw: 2200,
      description: "레거시 SKU → 기본 2,200원"
    },
    family_addon: {
      sku: "family_addon",
      label: "가족보호 옵션",
      monthlyKrw: 700,
      annualKrw: 8400,
      description: "대상자 1인당 월 700원 · 최대 6명 · 기본·개인 DCC 선택 가능"
    },
    dcc_addon: {
      sku: "dcc_addon",
      label: "개인 DCC(레거시)",
      monthlyKrw: 5600,
      annualKrw: 67200,
      description: "레거시 DCC 추가 → 본체 5,600원"
    },
    soho_broadcast_addon: {
      sku: "soho_broadcast_addon",
      label: "개인 DCC(레거시)",
      monthlyKrw: 5600,
      annualKrw: 67200,
      description: "레거시 broadcast → 개인 DCC"
    },
    space_world: {
      sku: "space_world",
      label: "SPACE WORLD",
      monthlyKrw: 28300,
      annualKrw: 339600,
      description: "SPACE WORLD 매장 입점 월 28,300원"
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
    periodExpiryNoticeKo: "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
  }
};

let cache = null;
let inflight = null;

export function getPricingConfigSync() {
  return cache || DEFAULT;
}

export function pricingNumbers() {
  const cfg = getPricingConfigSync();
  return {
    b2bMonthly: cfg.plans.b2b_full_package.monthlyKrw,
    b2bAnnual: cfg.plans.b2b_full_package.annualKrw,
    b2bStaffListMonthly: cfg.legacy.b2bStaffListMonthlyKrw ?? 14100,
    b2bRepListMonthly: cfg.legacy.b2bRepListMonthlyKrw ?? 14100,
    sohoMonthly: cfg.plans.soho_activity.monthlyKrw,
    sohoAnnual: cfg.plans.soho_activity.annualKrw,
    broadcastMonthly:
      cfg.plans.dcc_addon?.monthlyKrw ?? cfg.plans.soho_broadcast_addon.monthlyKrw,
    broadcastAnnual:
      cfg.plans.dcc_addon?.annualKrw ?? cfg.plans.soho_broadcast_addon.annualKrw,
    paidListMonthly: cfg.legacy.paidListMonthlyKrw,
    paidListAnnual: cfg.legacy.paidListAnnualKrw,
    referralDiscountRate: 0,
    referralMonthly: cfg.plans.soho_activity.monthlyKrw,
    referralAnnual: cfg.plans.soho_activity.annualKrw,
    personalComboMonthly: cfg.legacy.personalComboAddonMonthlyKrw,
    personalComboAnnual: cfg.legacy.personalComboAddonAnnualKrw ?? 67200,
    dccAddonMonthly: cfg.legacy.dccAddonMonthlyKrw ?? 5600,
    familyAddonPerMemberMonthly: cfg.legacy.familyAddonPerMemberMonthlyKrw ?? 700,
    spaceWorldMonthly: cfg.legacy.spaceWorldMonthlyKrw ?? 28300,
    officialOrgMonthly: cfg.legacy.officialOrgMonthlyKrw ?? 14100
  };
}

export async function fetchPricingConfig({ force = false } = {}) {
  if (!force && cache) return cache;
  if (!force && inflight) return inflight;
  inflight = fetch(apiUrl("/api/pricing/config"))
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.config) throw new Error(data.error || "요금 설정 조회 실패");
      cache = data.config;
      return cache;
    })
    .catch(() => {
      cache = cache || DEFAULT;
      return cache;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function ensurePricingConfigLoaded() {
  return fetchPricingConfig();
}

export function setPricingConfigLocal(config) {
  cache = config;
}
