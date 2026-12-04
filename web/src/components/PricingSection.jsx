import { useState } from "react";
import {
  CheckCircle,
  ChevronRight,
  ArrowRight,
  Sparkles,
  Zap,
  Building2,
  Phone,
  Layers
} from "lucide-react";
import { VlueBrandMark } from "./VlueBrandLogo.jsx";
import PricingDetailModal from "./PricingDetailModal.jsx";

/**
 * 4개 컴팩트 요금제 카드 정의 (카드당 최대 3~4개 필수 노출 항목으로 제한)
 * 1) 타이틀 & 배지
 * 2) 대표 월 이용금액 & 정가 대비 할인율
 * 3) 핵심 요약 혜택 3개 Bullet List (CheckCircle 아이콘)
 * 4) [상세 혜택 보기 >] 버튼
 * 5) 하단 메인 CTA 버튼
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
    isRecommended: false
  },
  {
    id: "paid",
    name: "개인 DCC",
    badge: "추천",
    badgeColor: "bg-blue-600 text-white shadow-xs",
    theme: "blue",
    price: 5600,
    listPrice: null,
    discountBadge: "월 정기결제",
    discountSubNote: "가족보호 관리자 권한 포함",
    period: "월",
    shortDesc: "디지털 신원 인증·신뢰 프로필(DCC)",
    bullets: [
      "DCC·쇼케이스 자동 해금 · BGM 광고 없음",
      "가족보호 관리자 기본 권한 포함 (별도 2,200원 폐지)",
      "가족 대상자는 인당 월 700원 옵션으로 추가(최대 6명)"
    ],
    ctaText: "가입·결제 계속하기",
    ctaStyle: "bg-primary-600 hover:bg-primary-700 text-white shadow-md shadow-primary-500/20",
    isRecommended: true
  },
  {
    id: "family_addon",
    name: "가족보호 옵션",
    badge: "애드온",
    badgeColor: "bg-violet-100 text-violet-700 border-violet-200",
    theme: "purple",
    price: 700,
    listPrice: null,
    discountBadge: "1인당",
    discountSubNote: "개인 DCC 구독자만 · 최대 6명",
    period: "월",
    shortDesc: "실시간 위치·위급 알림",
    bullets: [
      "신청 즉시 인원×700원 단건 승인 후 오픈",
      "다음 결제일부터 5,600원+(인원×700원) 합산 청구",
      "회원은 앱 푸시 · 비회원은 카톡 공유 링크+웹 푸시"
    ],
    ctaText: "가족 인원 추가하기",
    ctaStyle: "bg-violet-600 hover:bg-violet-700 text-white shadow-md shadow-violet-500/20",
    isRecommended: false
  },
  {
    id: "b2b",
    name: "공식계정",
    badge: "공식",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-200",
    theme: "gold",
    price: 14100,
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
    isRecommended: false
  },
  {
    id: "space_world",
    name: "SPACE WORLD",
    badge: "매장 입점",
    badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-200",
    theme: "green",
    price: 28300,
    listPrice: null,
    discountBadge: "월 입점",
    discountSubNote: "브랜드 입점은 선택적 비용",
    period: "월",
    shortDesc: "가상 쇼룸 + 중앙 안내소 지역 검색 노출",
    bullets: [
      "가상 쇼룸 운영",
      "중앙 안내소 지역 검색 노출",
      "광장 간판은 본사·독립 브랜드 중심"
    ],
    ctaText: "입점 문의",
    ctaStyle: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20",
    isRecommended: false
  }
];

/**
 * PricingSection: 컴팩트 4개 요금제 카드 그리드 및 상세 혜택 팝업 모달 제공 컴포넌트
 */
export default function PricingSection({
  user,
  onLoginClick,
  onDownloadClick,
  onApplyTier,
  className = ""
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTierId, setSelectedTierId] = useState("paid");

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
    if (onApplyTier) {
      onApplyTier(tierId);
      return;
    }
    if (onDownloadClick) {
      onDownloadClick();
      return;
    }
    try {
      window.location.hash = "checkout";
    } catch {
      if (!user && onLoginClick) onLoginClick();
    }
  };

  return (
    <div className={`w-full ${className}`}>
      {/* 4개 컴팩트 요금제 카드 그리드 (동일 세로 높이) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
        {COMPACT_PRICING_TIERS.map((tier) => {
          const isFree = tier.id === "free";
          const isPaid = tier.id === "paid";
          const isExtension = tier.id === "dcc_addon" || tier.id === "family_addon";
          const isB2b = tier.id === "b2b";

          return (
            <div
              key={tier.id}
              className={`relative flex flex-col h-full rounded-3xl border bg-white p-6 sm:p-7 shadow-card transition-all duration-200 hover:shadow-card-hover hover:-translate-y-1 ${
                isPaid
                  ? "border-primary-400 ring-2 ring-primary-500/20 bg-gradient-to-b from-blue-50/50 via-white to-white scale-[1.01]"
                  : isExtension
                  ? "border-violet-200"
                  : isB2b
                  ? "border-amber-200/90"
                  : "border-slate-200"
              }`}
            >
              {/* 1) 요금제 대표 타이틀 & 배지 */}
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

              {/* 2) 대표 월 이용금액 & 정가 대비 할인율 */}
              <div className="min-h-[82px] flex flex-col justify-end pt-4 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2 mb-1">
                  {tier.listPrice ? (
                    <span className="text-xs font-semibold text-slate-400 line-through">
                      정가 {tier.listPrice.toLocaleString("ko-KR")}원
                    </span>
                  ) : null}
                  {tier.discountBadge ? (
                    <span
                      className={`text-[11px] font-extrabold px-1.5 py-0.5 rounded ${
                        isFree
                          ? "text-emerald-700 bg-emerald-50"
                          : isPaid
                          ? "text-rose-600 bg-rose-50"
                          : isExtension
                          ? "text-violet-700 bg-violet-50"
                          : "text-amber-700 bg-amber-50"
                      }`}
                    >
                      {tier.discountBadge}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-baseline gap-1">
                  <span className="text-3xl sm:text-[32px] font-black font-inter tracking-tight text-slate-900 leading-none">
                    {isFree ? "무료" : `${tier.price.toLocaleString("ko-KR")}원`}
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

              {/* 3) 핵심 요약 혜택 Bullet List 3개 */}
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
                            : isExtension
                            ? "text-violet-600"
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
              </div>

              {/* 4) [상세 혜택 보기 >] 우측 화살표 링크 버튼 */}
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

              {/* 5) 하단 메인 CTA 버튼 */}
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

      {/* 서비스 제공기간 및 소진 규정 안내 (NHN KCP PG 심사 필수) */}
      <div className="mt-8 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-center">
        <p className="text-xs sm:text-sm font-semibold text-slate-700 leading-relaxed" style={{ wordBreak: "keep-all" }}>
          본 서비스는 결제일로부터 1개월 동안 제공되며, 기간 경과 시 서비스 이용 권한이 자동 소진/종료됩니다.
        </p>
      </div>

      {/* [상세 혜택 보기] 팝업 모달 */}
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
