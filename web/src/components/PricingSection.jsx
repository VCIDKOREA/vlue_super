import { useState } from "react";
import {
  CheckCircle,
  ChevronRight,
  ArrowRight,
  Sparkles,
  Layers,
  Minus,
  Plus
} from "lucide-react";
import PricingDetailModal from "./PricingDetailModal.jsx";
import {
  MAX_FAMILY_MEMBERS,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_PERSONAL_BASIC_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  quotePersonalPlanWithFamilyKrw
} from "../lib/membershipBm.js";

const CHECKOUT_PLAN_KEY = "vlue_checkout_plan";
const CHECKOUT_FAMILY_KEY = "vlue_checkout_family_seats";

/**
 * 요금제 카드 — 무료 · 기본 2,200 · 개인 DCC 5,600 · 공식계정
 * 가족보호는 독립 카드가 아니라 2,200/5,600 카드 내 스텝퍼로 선택
 */
export const COMPACT_PRICING_TIERS = [
  {
    id: "free",
    name: "무료",
    badge: "기본 무료",
    badgeColor: "bg-slate-100 text-slate-700 border-slate-200",
    theme: "slate",
    price: 0,
    listPrice: null,
    discountBadge: "영구 무료",
    period: "무료",
    shortDesc: "블루 쇼케이스 · VLUE SOUND BGM 제공",
    bullets: [
      "블루 쇼케이스 제공",
      "VLUE SOUND BGM 제공",
      "띠배너 광고 및 보상형 광고 노출"
    ],
    ctaText: "무료로 시작",
    ctaStyle: "bg-slate-100 hover:bg-slate-200 text-slate-800",
    familySelectable: false,
    isRecommended: false
  },
  {
    id: "basic",
    name: "기본",
    badge: "월 정기결제",
    badgeColor: "bg-sky-100 text-sky-800 border-sky-200",
    theme: "sky",
    price: PRICE_PERSONAL_BASIC_MONTHLY_KRW,
    listPrice: null,
    discountBadge: "월 정기결제",
    discountSubNote: "가족보호 옵션 선택 가능",
    period: "월",
    shortDesc: "기본·보호 기능 · 쇼케이스/BGM 광고 없음",
    bullets: [
      "쇼케이스 자동 해금 · BGM 광고 없음",
      "띠배너 광고는 유료 회원도 노출",
      "가족보호 옵션 인당 월 700원(최대 6명)"
    ],
    ctaText: "가입·결제 계속하기",
    ctaStyle: "bg-sky-600 hover:bg-sky-700 text-white shadow-md shadow-sky-500/20",
    familySelectable: true,
    isRecommended: false
  },
  {
    id: "paid",
    name: "개인 DCC",
    badge: "추천",
    badgeColor: "bg-blue-600 text-white shadow-xs",
    theme: "blue",
    price: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    listPrice: null,
    discountBadge: "월 정기결제",
    discountSubNote: "DCC · 가족보호 관리자 포함",
    period: "월",
    shortDesc: "디지털 신원 인증·신뢰 프로필(DCC)",
    bullets: [
      "DCC·쇼케이스 자동 해금 · BGM 광고 없음",
      "가족보호 관리자 기본 권한 포함",
      "가족보호 옵션 인당 월 700원(최대 6명)"
    ],
    ctaText: "가입·결제 계속하기",
    ctaStyle: "bg-primary-600 hover:bg-primary-700 text-white shadow-md shadow-primary-500/20",
    familySelectable: true,
    isRecommended: true
  },
  {
    id: "b2b",
    name: "공식계정",
    badge: "공식",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-200",
    theme: "gold",
    price: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    listPrice: null,
    discountBadge: "공식계정",
    discountSubNote: "지자체·복지는 승인 시 0원",
    period: "월",
    shortDesc: "기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직",
    bullets: [
      "공식 계정 관리페이지 제공",
      "공식 배지·DCC·커스텀 배너·외부 링크",
      "발신 시 커스텀 배너 송출 · 수신 시 구글 띠배너"
    ],
    ctaText: "공식계정 가입하기",
    ctaStyle: "bg-amber-400 hover:bg-amber-300 text-slate-900 font-black shadow-md shadow-amber-400/20",
    familySelectable: false,
    isRecommended: false
  }
];

function FamilySeatStepper({ value, onChange, basePrice }) {
  const seats = Math.max(0, Math.min(MAX_FAMILY_MEMBERS, Number(value) || 0));
  const familyKrw = seats * PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW;
  const total = quotePersonalPlanWithFamilyKrw(basePrice, seats);

  return (
    <div className="mt-3 rounded-2xl border border-violet-200 bg-violet-50/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-black text-violet-900">가족보호 옵션</p>
        <p className="text-[10px] font-bold text-violet-700">
          인당 {PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 최대{" "}
          {MAX_FAMILY_MEMBERS}명
        </p>
      </div>
      <div className="mt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          aria-label="가족 인원 감소"
          disabled={seats <= 0}
          onClick={() => onChange(Math.max(0, seats - 1))}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-200 bg-white text-violet-800 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <div className="min-w-[3.5rem] text-center">
          <p className="text-xl font-black tabular-nums text-slate-900">{seats}</p>
          <p className="text-[10px] font-bold text-violet-700">명</p>
        </div>
        <button
          type="button"
          aria-label="가족 인원 증가"
          disabled={seats >= MAX_FAMILY_MEMBERS}
          onClick={() => onChange(Math.min(MAX_FAMILY_MEMBERS, seats + 1))}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-200 bg-white text-violet-800 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 space-y-0.5 text-center text-[11px] font-semibold text-slate-700">
        <p>
          가족 추가{" "}
          <span className="tabular-nums text-violet-800">
            +{familyKrw.toLocaleString("ko-KR")}원
          </span>
        </p>
        <p className="text-[12px] font-black text-slate-900">
          합산{" "}
          <span className="tabular-nums">{total.toLocaleString("ko-KR")}원</span>
          <span className="font-semibold text-slate-500">/월</span>
        </p>
      </div>
    </div>
  );
}

function persistCheckoutSelection(planId, familySeats) {
  try {
    sessionStorage.setItem(CHECKOUT_PLAN_KEY, planId);
    sessionStorage.setItem(CHECKOUT_FAMILY_KEY, String(Math.max(0, familySeats || 0)));
  } catch {
    /* ignore */
  }
}

export default function PricingSection({
  user,
  onLoginClick,
  onDownloadClick,
  onApplyTier,
  className = ""
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTierId, setSelectedTierId] = useState("paid");
  const [familyByTier, setFamilyByTier] = useState({ basic: 0, paid: 0 });

  const handleOpenDetailModal = (tierId) => {
    setSelectedTierId(tierId);
    setModalOpen(true);
  };

  const handleJoinPayAction = (tierId) => {
    if (tierId === "b2b" || tierId === "b2b_admin") {
      try {
        sessionStorage.setItem("vlue_auth_audience", "official");
        sessionStorage.setItem("vlue_official_intent", "apply");
      } catch {
        /* ignore */
      }
      if (onApplyTier) {
        onApplyTier(tierId);
        return;
      }
      const mobile =
        typeof window !== "undefined" &&
        (window.location.pathname.startsWith("/m/") ||
          (window.matchMedia && window.matchMedia("(max-width: 768px)").matches));
      window.location.assign(mobile ? "/m/official-console" : "/official-console");
      return;
    }

    const seats =
      tierId === "basic" || tierId === "paid" ? Number(familyByTier[tierId] || 0) : 0;
    persistCheckoutSelection(tierId, seats);

    if (onApplyTier) {
      onApplyTier(tierId, { familySeats: seats });
      return;
    }
    if (onDownloadClick) {
      onDownloadClick();
      return;
    }
    try {
      window.location.hash = `checkout/${tierId}`;
    } catch {
      if (!user && onLoginClick) onLoginClick();
    }
  };

  return (
    <div className={`w-full ${className}`}>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
        {COMPACT_PRICING_TIERS.map((tier) => {
          const isFree = tier.id === "free";
          const isBasic = tier.id === "basic";
          const isPaid = tier.id === "paid";
          const isB2b = tier.id === "b2b";
          const seats = familyByTier[tier.id] || 0;
          const displayPrice = tier.familySelectable
            ? quotePersonalPlanWithFamilyKrw(tier.price, seats)
            : tier.price;

          return (
            <div
              key={tier.id}
              className={`relative flex flex-col h-full rounded-3xl border bg-white p-6 sm:p-7 shadow-card transition-all duration-200 hover:shadow-card-hover hover:-translate-y-1 ${
                isPaid
                  ? "border-primary-400 ring-2 ring-primary-500/20 bg-gradient-to-b from-blue-50/50 via-white to-white scale-[1.01]"
                  : isBasic
                    ? "border-sky-200"
                    : isB2b
                      ? "border-amber-200/90"
                      : "border-slate-200"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black border ${tier.badgeColor}`}
                  >
                    {isPaid ? <Sparkles className="w-3 h-3 text-amber-300" /> : null}
                    {tier.badge}
                  </span>
                  {isPaid ? (
                    <span className="text-[11px] font-bold text-primary-600 bg-primary-50 px-2 py-0.5 rounded-md">
                      추천
                    </span>
                  ) : null}
                </div>

                <h3 className="text-xl sm:text-2xl font-black text-slate-900 mt-3.5 tracking-tight">
                  {tier.name}
                </h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-1" style={{ wordBreak: "keep-all" }}>
                  {tier.shortDesc}
                </p>
              </div>

              <div className="min-h-[82px] flex flex-col justify-end pt-4 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2 mb-1">
                  {tier.discountBadge ? (
                    <span
                      className={`text-[11px] font-extrabold px-1.5 py-0.5 rounded ${
                        isFree
                          ? "text-emerald-700 bg-emerald-50"
                          : isPaid
                            ? "text-rose-600 bg-rose-50"
                            : isBasic
                              ? "text-sky-700 bg-sky-50"
                              : "text-amber-700 bg-amber-50"
                      }`}
                    >
                      {tier.discountBadge}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-baseline gap-1">
                  <span className="text-3xl sm:text-[32px] font-black font-inter tracking-tight text-slate-900 leading-none">
                    {isFree ? "무료" : `${displayPrice.toLocaleString("ko-KR")}원`}
                  </span>
                  <span className="text-xs font-bold text-slate-500">/{tier.period}</span>
                </div>

                {tier.discountSubNote ? (
                  <p className="text-[11px] font-medium text-slate-400 mt-1 truncate">
                    {tier.discountSubNote}
                  </p>
                ) : (
                  <div className="h-[18px]" />
                )}
              </div>

              <div className="py-4 flex-1">
                <ul className="space-y-2.5">
                  {tier.bullets.map((bullet, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-[13px] leading-snug text-slate-700"
                    >
                      <CheckCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isPaid
                            ? "text-primary-600"
                            : isBasic
                              ? "text-sky-600"
                              : isB2b
                                ? "text-amber-500"
                                : "text-emerald-600"
                        }`}
                      />
                      <span className="font-medium" style={{ wordBreak: "keep-all" }}>
                        {bullet}
                      </span>
                    </li>
                  ))}
                </ul>

                {tier.familySelectable ? (
                  <FamilySeatStepper
                    value={seats}
                    basePrice={tier.price}
                    onChange={(next) =>
                      setFamilyByTier((prev) => ({ ...prev, [tier.id]: next }))
                    }
                  />
                ) : null}
              </div>

              <div className="pt-1 pb-3">
                <button
                  type="button"
                  onClick={() => handleOpenDetailModal(tier.id)}
                  className="group flex w-full items-center justify-between rounded-xl border border-slate-200/90 bg-slate-50/70 hover:bg-slate-100/90 px-3.5 py-2.5 text-xs font-bold text-slate-700 transition active:scale-[0.99]"
                  aria-label={`${tier.name} 상세 혜택 보기`}
                >
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-slate-400 group-hover:text-primary-600 transition-colors" />
                    <span>상세 혜택 보기</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-800 group-hover:translate-x-0.5 transition-all" />
                </button>
              </div>

              <div className="mt-auto pt-1">
                <button
                  type="button"
                  onClick={() => handleJoinPayAction(tier.id)}
                  className={`w-full py-3 px-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-1.5 active:scale-[0.99] ${tier.ctaStyle}`}
                >
                  <span>{tier.ctaText}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-8 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-center">
        <p className="text-xs sm:text-sm font-semibold text-slate-700 leading-relaxed" style={{ wordBreak: "keep-all" }}>
          본 서비스는 결제일로부터 1개월 동안 제공되며, 기간 경과 시 서비스 이용 권한이 자동 소진/종료됩니다.
        </p>
      </div>

      <PricingDetailModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        tierId={selectedTierId}
        onSelectTier={(id) => setSelectedTierId(id)}
        onApply={(id) => handleJoinPayAction(id)}
      />
    </div>
  );
}
