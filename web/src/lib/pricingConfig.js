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
    soho_activity: {
      sku: "soho_activity",
      label: "개인 유료",
      monthlyKrw: 2200,
      annualKrw: 26400,
      listMonthlyKrw: 2200,
      description:
        "개인 유료 월 2,200원(VAT 포함). 쇼케이스 자동 해금·BGM 광고 없음. 띠배너 광고는 노출. 연간 결제 없음. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
    },
    dcc_addon: {
      sku: "dcc_addon",
      label: "DCC 추가",
      monthlyKrw: 1100,
      annualKrw: 13200,
      description:
        "DCC 추가 월 1,100원. 요금제 선택 시 옵션 또는 기존 개인 유료 회원의 별도 추가결제. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
    },
    soho_broadcast_addon: {
      sku: "soho_broadcast_addon",
      label: "DCC 추가(레거시 SKU)",
      monthlyKrw: 1100,
      annualKrw: 13200,
      description: "레거시 SKU — DCC 추가와 동일(월 1,100원)."
    }
  },
  legacy: {
    paidListMonthlyKrw: 2200,
    paidListAnnualKrw: 26400,
    referralDiscountRate: 0,
    personalComboAddonMonthlyKrw: 1100,
    personalComboAddonAnnualKrw: 13200,
    b2bRepListMonthlyKrw: 14100,
    b2bStaffListMonthlyKrw: 14100,
    mobilePromoMonthlyKrw: 2200,
    mobilePromoAnnualKrw: 26400,
    referralMonthlyKrw: 2200,
    referralAnnualKrw: 26400,
    dccAddonMonthlyKrw: 1100,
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
    personalComboAnnual: cfg.legacy.personalComboAddonAnnualKrw ?? 13200,
    dccAddonMonthly: cfg.legacy.dccAddonMonthlyKrw ?? 1100,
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
