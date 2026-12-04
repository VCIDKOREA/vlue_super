import { useEffect } from "react";
import {
  X,
  CheckCircle,
  Star,
  Sparkles,
  Phone,
  Building2,
  ShieldCheck,
  AlertCircle,
  CreditCard,
  ArrowRight,
  HelpCircle,
  Percent,
  Calendar,
  Layers
} from "lucide-react";
import { VlueBrandMark } from "./VlueBrandLogo.jsx";

/**
 * 4개 요금제별 전체 풀 스펙 및 상세 정책 데이터
 */
export const PRICING_DETAIL_SPECS = {
  free: {
    id: "free",
    name: "일반 회원 (Free)",
    badge: "기본 무료",
    badgeColor: "bg-slate-100 text-slate-700 border-slate-200",
    themeColor: "slate",
    price: 0,
    listPrice: null,
    discountRate: null,
    period: "영구 무료",
    headline: "발신자 신원 확인 · 기본 쇼케이스 무료 체험",
    summary:
      "일반 통화 수신 시 발신자 신원을 안전하게 확인하고, 나만의 블루 쇼케이스와 VLUE SOUND BGM을 무료로 이용할 수 있는 VLUÉ 기본 플랜입니다.",
    coreSpecs: [
      { label: "블루 쇼케이스", value: "제공" },
      { label: "디지털 인증명함(DCC)", value: "미제공 (유료 플랜 전용)" },
      { label: "VLUE SOUND BGM", value: "제공" },
      { label: "케이스함 & 소셜링크", value: "기본 제공" },
      { label: "가족보호 시스템", value: "보호자 등록 시 상속" },
      { label: "본인확인 (PASS)", value: "필수" }
    ],
    fullBullets: [
      "일반 통화 시 수신 화면에서 발신자 신원 확인 및 스팸/사기 제보 데이터를 실시간으로 확인합니다.",
      "블루 쇼케이스 · VLUE SOUND BGM · 케이스함·소셜링크 연동 기능이 무료로 기본 제공됩니다.",
      "비즈니스 링크 및 디지털인증명함(DCC)은 정식 유료 구독 플랜에서만 발급 및 송출이 가능합니다.",
      "유료 보호자가 가족플랜으로 등록해줄 경우, 쇼케이스 5페이지·BGM 풀 등 유료 쇼케이스 기능을 무료로 이용할 수 있습니다. (단, 본인 명의 DCC는 상속 제외)",
      "PASS 휴대폰 본인인증 가입을 통해 안전하고 신뢰할 수 있는 소통 기반을 제공합니다."
    ],
    eventConditions: {
      title: "가입 및 이용 안내",
      items: [
        "별도 결제 비용 없이 영구 무료로 이용하실 수 있습니다.",
        "앱 설치 및 휴대폰 본인인증 완료 시 즉시 기본 혜택이 적용됩니다.",
        "언제든지 기본(월 2,200원) 또는 개인 DCC(월 5,600원)로 업그레이드하면 가족보호 옵션(인당 월 700원)을 선택할 수 있습니다."
      ]
    },
    familyProtection: {
      title: "가족보호 시스템 적용 정책",
      desc: "단독 무료 회원은 가족을 등록할 수 없으나, 기본·개인 DCC 이용자의 보호자 계정에서 가족으로 등록되면 쇼케이스 5페이지 및 BGM 풀 플레이어 혜택을 상속받아 이용할 수 있습니다."
    },
    billingPolicy: {
      title: "결제 주기 및 청약철회/환불 규정",
      desc: "일반 회원 플랜은 결제 및 청구 금액이 일체 발생하지 않습니다. 유료 전환 결제 시에는 유료 회원 환불 규정이 적용됩니다."
    },
    ctaText: "앱에서 무료로 시작하기"
  },

  basic: {
    id: "basic",
    name: "기본",
    badge: "월 정기결제",
    badgeColor: "bg-sky-100 text-sky-800 border-sky-200",
    themeColor: "sky",
    price: 2200,
    listPrice: null,
    discountRate: "VAT 포함",
    period: "월",
    headline: "기본·보호 기능 · 쇼케이스/BGM 광고 없음 · 가족보호 옵션 선택 가능",
    summary:
      "기본 월 2,200원(VAT 포함). 쇼케이스·BGM 광고 없이 기본·보호 기능을 이용하고, 가족보호 옵션(인당 월 700원)을 함께 선택할 수 있습니다.",
    coreSpecs: [
      { label: "쇼케이스·BGM", value: "자동 해금 · 광고 없음" },
      { label: "DCC", value: "미포함 (개인 DCC로 업그레이드)" },
      { label: "가족보호", value: "옵션 선택 가능" },
      { label: "가족 대상자", value: "인당 월 +700원 (최대 6명)" },
      { label: "일할 계산", value: "없음" },
      { label: "결제 주기", value: "1개월(30일) 정기결제" }
    ],
    fullBullets: [
      "기본·보호 기능과 쇼케이스·BGM(광고 없음)을 제공합니다.",
      "가족보호 옵션을 카드 내 인원 조절기로 선택하면 인당 월 700원이 합산됩니다(최대 6명).",
      "디지털 신원 인증명함(DCC)이 필요하면 개인 DCC(월 5,600원)로 업그레이드하세요.",
      "연간·일할 계산 없으며 웹 PG(PortOne/KCP) 월 정기결제만 지원합니다.",
      "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    ],
    eventConditions: {
      title: "추가 옵션 및 안내",
      items: [
        "가족보호 옵션: 대상자 1인당 월 700원 · 최대 6명",
        "추천인 입력은 선택이며 요금 할인은 없습니다.",
        "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
      ]
    },
    familyProtection: {
      title: "가족보호",
      desc: "기본 플랜에서도 가족보호 인원을 선택·추가 결제할 수 있습니다. 회원/비회원 알림 분기는 서비스 내 가족보호 안내를 따릅니다."
    },
    billingPolicy: {
      title: "결제 주기 및 취소·환불 규정",
      desc: "월간 결제(1개월·30일 단위) 상품입니다. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다. 결제 후 7일 이내에 서비스를 전혀 이용하지 않은 경우 전액 환불(청약철회)이 가능합니다."
    },
    ctaText: "가입·결제 계속하기"
  },

  paid: {
    id: "paid",
    name: "개인 DCC",
    badge: "월 정기결제",
    badgeColor: "bg-blue-600 text-white shadow-xs",
    themeColor: "blue",
    price: 5600,
    listPrice: null,
    discountRate: "VAT 포함",
    period: "월",
    headline: "디지털 신원 인증·신뢰 프로필(DCC) · 가족보호 관리자 권한 포함",
    summary:
      "개인 DCC 월 5,600원(VAT 포함). 디지털 신원·신뢰 프로필과 가족보호 관리자 권한이 포함되며, 가족보호 옵션(인당 월 700원)을 함께 선택할 수 있습니다.",
    coreSpecs: [
      { label: "DCC", value: "본체 포함" },
      { label: "쇼케이스·BGM", value: "자동 해금 · 광고 없음" },
      { label: "가족보호 관리자", value: "기본 권한 포함" },
      { label: "가족 대상자", value: "인당 월 +700원 (최대 6명)" },
      { label: "일할 계산", value: "없음" },
      { label: "결제 주기", value: "1개월(30일) 정기결제" }
    ],
    fullBullets: [
      "디지털 신원 인증·신뢰 프로필(DCC)이 본체에 포함됩니다.",
      "가족보호 관리자 권한이 포함되며, 대상자는 인당 월 700원 옵션으로 추가합니다(최대 6명).",
      "플랜 결제 시 가족 인원을 함께 선택하면 5,600+(인원×700)이 합산 청구됩니다.",
      "이미 이용 중이면 추가 인원만 인당 700원으로 결제할 수 있습니다.",
      "연간·일할 계산 없으며 웹 PG(PortOne/KCP) 월 정기결제만 지원합니다.",
      "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    ],
    eventConditions: {
      title: "추가 옵션 및 안내",
      items: [
        "가족보호 옵션: 대상자 1인당 월 700원 · 최대 6명",
        "추천인 입력은 선택이며 요금 할인은 없습니다. 추후 업데이트 콘텐츠 관련 혜택이 안내됩니다.",
        "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
      ]
    },
    familyProtection: {
      title: "가족보호",
      desc: "개인 DCC에 관리자 권한이 포함됩니다. 대상자 추가·회원/비회원 알림 분기는 서비스 내 가족보호 안내를 따릅니다."
    },
    billingPolicy: {
      title: "결제 주기 및 취소·환불 규정",
      desc: "월간 결제(1개월·30일 단위) 상품입니다. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다. 결제 후 7일 이내에 서비스를 전혀 이용하지 않은 경우 전액 환불(청약철회)이 가능합니다."
    },
    ctaText: "가입·결제 계속하기"
  },

  /** @deprecated 독립 카드 제거 — 기본/개인 DCC 카드 내 스텝퍼로 선택 */
  family_addon: {
    id: "family_addon",
    name: "가족보호 옵션",
    badge: "애드온",
    badgeColor: "bg-violet-100 text-violet-700 border-violet-200",
    themeColor: "purple",
    price: 700,
    listPrice: null,
    discountRate: "VAT 포함",
    period: "월/인",
    headline: "실시간 위치·위급 알림 · 인당 월 700원",
    summary:
      "기본(월 2,200원) 또는 개인 DCC(월 5,600원) 이용 중 추가 가능. 대상자 1인당 월 700원(최대 6명). 일할 계산 없이 즉시 단건 승인 후 다음 결제일 합산.",
    coreSpecs: [
      { label: "대상", value: "기본·개인 DCC 이용자" },
      { label: "금액", value: "월 700원/인" },
      { label: "상한", value: "최대 6명" },
      { label: "즉시 결제", value: "인원×700원 단건 승인" },
      { label: "정기 합산", value: "이용 플랜+(인원×700)" },
      { label: "알림", value: "회원 FCM · 비회원 카톡 공유+웹 푸시" }
    ],
    fullBullets: [
      "신청 즉시 추가 인원×700원이 단건 승인된 뒤 기능이 오픈됩니다.",
      "다음 정기결제일부터 현재 이용 플랜 금액과 활성 가족 인원×700원을 단일 청구서로 합산합니다.",
      "VLUÉ 회원은 앱 푸시로, 비회원은 보호 웹 링크·웹 푸시로 알림을 받습니다(유료 알림톡 없음).",
      "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    ],
    eventConditions: {
      title: "구매 조건",
      items: [
        "기본(월 2,200원) 또는 개인 DCC(월 5,600원) 이용 중이어야 합니다.",
        "최대 등록 상한은 6명입니다.",
        "추천인 요금 할인은 적용되지 않습니다."
      ]
    },
    familyProtection: {
      title: "가족보호",
      desc: "본 옵션은 대상자 슬롯 결제입니다. 기본·개인 DCC 카드에서 인원 조절기로도 선택할 수 있습니다."
    },
    billingPolicy: {
      title: "결제 주기",
      desc: "즉시 단건 승인 후 다음 정기결제일에 합산 청구됩니다. 일할 계산은 없습니다. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    },
    ctaText: "가족 인원 추가하기"
  },

  /** @deprecated → family_addon / personal DCC 통합 */
  dcc_addon: {
    id: "dcc_addon",
    name: "개인 DCC",
    badge: "본체",
    badgeColor: "bg-violet-100 text-violet-700 border-violet-200",
    themeColor: "purple",
    price: 5600,
    listPrice: null,
    discountRate: "VAT 포함",
    period: "월",
    headline: "개인 DCC(레거시 표기) — 본체 5,600원",
    summary:
      "기존 DCC 추가 표기는 개인 DCC 본체(월 5,600원)로 통합되었습니다. 가족보호 관리자 권한이 포함됩니다.",
    coreSpecs: [
      { label: "금액", value: "월 5,600원" },
      { label: "DCC", value: "본체 포함" },
      { label: "가족보호 관리자", value: "포함" },
      { label: "가족 대상자", value: "인당 +700원" },
      { label: "단독 가입", value: "개인 DCC로 가입" },
      { label: "추천인 할인", value: "없음" }
    ],
    fullBullets: [
      "DCC는 개인 본체에 포함되며 별도 1,100원 추가 상품은 폐지되었습니다.",
      "가족보호 대상자는 인당 월 700원 옵션으로 추가합니다.",
      "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    ],
    eventConditions: {
      title: "안내",
      items: [
        "신규 가입은 개인 DCC(월 5,600원)를 선택해 주세요.",
        "추천인 요금 할인은 적용되지 않습니다."
      ]
    },
    familyProtection: {
      title: "가족보호",
      desc: "개인 DCC에 관리자 권한이 포함됩니다."
    },
    billingPolicy: {
      title: "결제 주기",
      desc: "월 5,600원 정기결제입니다. 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    },
    ctaText: "개인 DCC 가입하기"
  },

  b2b: {
    id: "b2b",
    name: "공식계정",
    badge: "공식계정",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-200",
    themeColor: "gold",
    price: 14100,
    listPrice: null,
    discountRate: "VAT 포함",
    period: "월",
    headline: "기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직",
    summary:
      "공식계정 월 14,100원(VAT 포함). 기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직을 위한 플랜입니다. 공식 계정 관리페이지, 공식 배지, DCC, 전용 커스텀 배너·외부 링크 등록 권한을 제공합니다. 지자체·복지기관 무상 지원은 관리자 승인 시 0원입니다.",
    coreSpecs: [
      { label: "대상", value: "기관 · 기업 · 단체 · 사업자 등" },
      { label: "관리페이지", value: "공식 계정 관리페이지 제공" },
      { label: "공식 배지·DCC", value: "포함" },
      { label: "외부 링크", value: "등록 가능" },
      { label: "발신 배너", value: "수신자에게 커스텀 배너 송출" },
      { label: "수신 배너", value: "일반 발신자 → 구글 띠배너" }
    ],
    fullBullets: [
      "기관 · 기업 · 단체 · 사업자 등 공식계정이 필요한 조직을 위한 플랜입니다.",
      "공식 계정 관리페이지를 제공합니다.",
      "발신 시: 상대(수신자) 화면에 공식계정 커스텀 띠배너가 송출됩니다.",
      "수신 시: 발신자가 일반 회원이면 내 화면에 구글 띠배너가 노출됩니다.",
      "공식 배지·DCC·전용 커스텀 배너·외부 링크 등록 권한이 포함됩니다.",
      "지자체·복지기관 무상 지원 대상은 관리자 승인 시 0원으로 처리됩니다.",
      "개인 유료와 별도 구독·별도 결제입니다.",
      "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다."
    ],
    eventConditions: {
      title: "요금·지원 안내",
      items: [
        "월 14,100원(VAT 포함) · 연간 결제 없음 · 1개월 정기결제",
        "지자체·복지기관 무상 지원: 관리자 승인 시 0원",
        "추천인 입력은 선택이며 요금 할인은 없습니다."
      ]
    },
    familyProtection: {
      title: "가족보호 시스템 적용 정책",
      desc: "공식계정 회선은 업무 전용으로 운영되므로 가족보호는 개인 유료 계정 정책을 따릅니다."
    },
    billingPolicy: {
      title: "결제 주기 및 취소·환불 규정",
      desc: "결제일로부터 1개월 동안 제공되며, 이용 기간 만료 시 잔여 혜택은 자동 소진됩니다. 법인 카드 정기 결제 또는 세금계산서 기반 월간 계약이 가능합니다."
    },
    ctaText: "공식계정 가입하기"
  }
};

/**
 * [상세 혜택 보기] 팝업 모달 컴포넌트
 */
/** 모달 탭 순서 — extension_line 등 레거시 중복 키 제외 */
const PRICING_DETAIL_TAB_IDS = ["free", "basic", "paid", "b2b"];

export default function PricingDetailModal({
  isOpen,
  onClose,
  tierId = "paid",
  onSelectTier,
  onApply
}) {
  const normalizedTierId =
    tierId === "extension_line" || tierId === "extension" ? "dcc_addon" : tierId;
  const currentTierId =
    normalizedTierId in PRICING_DETAIL_SPECS ? normalizedTierId : "paid";
  const plan = PRICING_DETAIL_SPECS[currentTierId];

  // ESC 키로 모달 닫기
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // 바디 스크롤 방지
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !plan) return null;

  const handleApplyClick = () => {
    onClose?.();
    onApply?.(plan.id);
  };

  const isFree = plan.id === "free";

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 sm:p-6 backdrop-blur-xs transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pricing-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="relative flex flex-col w-full max-w-2xl max-h-[90vh] rounded-3xl bg-white shadow-2xl ring-1 ring-black/10 overflow-hidden animate-fade-in">
        {/* 상단 헤더 영역 */}
        <div className="relative border-b border-slate-100 bg-slate-50/70 px-6 py-5 sm:px-8 sm:py-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${plan.badgeColor}`}>
                  {plan.badge}
                </span>
                <span className="text-xs font-semibold text-slate-500">요금제 상세 스펙 안내</span>
              </div>
              <h2 id="pricing-modal-title" className="text-2xl sm:text-3xl font-black text-slate-900 mt-2 tracking-tight">
                {plan.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1" style={{ wordBreak: "keep-all" }}>
                {plan.headline}
              </p>
            </div>

            {/* 우측 상단 닫기 [X] 버튼 */}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition active:scale-95"
              aria-label="닫기"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 요금제 간편 전환 탭 (무료·개인·DCC·공식계정) */}
          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-200/60 pt-3">
            {PRICING_DETAIL_TAB_IDS.map((k) => {
              const item = PRICING_DETAIL_SPECS[k];
              if (!item) return null;
              const isSelected = item.id === plan.id;
              const tabLabel =
                item.id === "free"
                  ? "일반"
                  : item.id === "basic"
                    ? "기본"
                    : item.id === "paid"
                      ? "DCC"
                      : item.id === "family_addon"
                        ? "가족"
                        : item.id === "dcc_addon"
                          ? "DCC"
                          : "공식";
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => onSelectTier?.(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    isSelected
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {tabLabel}
                </button>
              );
            })}
          </div>

          {/* 가격 요약 배너 */}
          <div className="mt-3.5 flex flex-wrap items-baseline gap-2 rounded-2xl bg-white border border-slate-200/80 p-3.5 shadow-xs">
            {plan.listPrice ? (
              <span className="text-xs font-semibold text-slate-400 line-through">
                정가 {plan.listPrice.toLocaleString("ko-KR")}원
              </span>
            ) : null}
            <div className="flex items-baseline gap-1">
              <span className="text-2xl sm:text-3xl font-black font-inter tracking-tight text-slate-900">
                {isFree ? "무료" : `${plan.price.toLocaleString("ko-KR")}원`}
              </span>
              <span className="text-xs font-bold text-slate-500">/{plan.period}</span>
            </div>
            {plan.discountRate ? (
              <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded-md text-xs font-black bg-rose-50 text-rose-600 border border-rose-100">
                {plan.discountRate}
              </span>
            ) : null}
          </div>
        </div>

        {/* 본문 스크롤 영역 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-6 sm:px-8 space-y-6 text-slate-800">
          {/* 1. 요약 소개 */}
          <div className="rounded-2xl bg-blue-50/60 border border-blue-100 p-4 text-xs sm:text-sm leading-relaxed text-blue-950" style={{ wordBreak: "keep-all" }}>
            <p className="font-semibold">{plan.summary}</p>
          </div>

          {/* 2. 핵심 사양 매트릭스 */}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              <Layers className="w-3.5 h-3.5 text-primary-600" />
              핵심 스펙 요약
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {plan.coreSpecs.map((spec) => (
                <div key={spec.label} className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-2.5">
                  <span className="block text-[11px] font-medium text-slate-500">{spec.label}</span>
                  <span
                    className="mt-0.5 block text-xs font-bold leading-snug text-slate-900"
                    style={{ wordBreak: "keep-all" }}
                  >
                    {spec.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 3. 풀 스펙 상세 제공 내역 */}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
              전체 제공 상세 혜택
            </h3>
            <ul className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-4">
              {plan.fullBullets.map((bullet, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed text-slate-700">
                  <CheckCircle className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
                  <span style={{ wordBreak: "keep-all" }}>{bullet}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* 4. 할인 프로모션 및 특별 조건 */}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              <Percent className="w-3.5 h-3.5 text-amber-500" />
              {plan.eventConditions.title}
            </h3>
            <div className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4 space-y-2">
              {plan.eventConditions.items.map((item, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs sm:text-[13px] leading-relaxed text-amber-950">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5" />
                  <span style={{ wordBreak: "keep-all" }}>{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 5. 가족보호 시스템 정책 */}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
              {plan.familyProtection.title}
            </h3>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:text-[13px] leading-relaxed text-slate-700" style={{ wordBreak: "keep-all" }}>
              {plan.familyProtection.desc}
            </div>
          </div>

          {/* 6. 결제 주기 및 청약철회/환불 규정 */}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              <CreditCard className="w-3.5 h-3.5 text-slate-500" />
              {plan.billingPolicy.title}
            </h3>
            <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 text-xs sm:text-[12.5px] leading-relaxed text-slate-600 space-y-2" style={{ wordBreak: "keep-all" }}>
              <p>{plan.billingPolicy.desc}</p>
              <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-primary-700">
                <a href="#terms" onClick={onClose} className="hover:underline">이용약관 안내 &gt;</a>
                <a href="#privacy" onClick={onClose} className="hover:underline">개인정보처리방침 &gt;</a>
                <a href="#refund" onClick={onClose} className="hover:underline">환불·청약철회 규정 &gt;</a>
              </div>
            </div>
          </div>

          {/* 서비스 제공기간 및 소진 규정 안내 (NHN KCP PG 심사 필수) */}
          <div className="rounded-2xl border border-blue-200/80 bg-blue-50/60 p-4 text-center">
            <p className="text-xs sm:text-[13px] font-semibold text-blue-900 leading-relaxed" style={{ wordBreak: "keep-all" }}>
              본 서비스는 결제일로부터 1개월 동안 제공되며, 기간 경과 시 서비스 이용 권한이 자동 소진/종료됩니다.
            </p>
          </div>
        </div>

        {/* 하단 푸터 CTA 버튼 영역 */}
        <div className="border-t border-slate-200 bg-white px-6 py-4 sm:px-8 sm:py-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition active:scale-95"
          >
            닫기
          </button>

          <button
            type="button"
            onClick={handleApplyClick}
            className={`flex-1 sm:flex-initial sm:min-w-[220px] py-3 px-5 rounded-xl font-bold text-xs sm:text-sm text-white transition flex items-center justify-center gap-2 shadow-md active:scale-98 ${
              plan.id === "b2b"
                ? "bg-amber-500 hover:bg-amber-600 text-slate-950 font-black shadow-amber-500/20"
                : plan.id === "dcc_addon"
                ? "bg-violet-600 hover:bg-violet-700 shadow-violet-500/20"
                : plan.id === "free"
                ? "bg-slate-800 hover:bg-slate-900"
                : "bg-primary-600 hover:bg-primary-700 shadow-primary-500/25"
            }`}
          >
            <span>{plan.ctaText}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
