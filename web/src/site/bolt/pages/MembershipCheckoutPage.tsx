import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Lock, Shield, HelpCircle } from "lucide-react";
import { VlueBrandMark } from "../../../components/VlueBrandLogo.jsx";
import {
  PRICE_PERSONAL_PAID_MONTHLY_KRW,
  PRICE_DCC_ADDON_MONTHLY_KRW,
  PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  REFERRAL_HELP_TOOLTIP_KO
} from "../../../lib/membershipBm.js";
import { openPaymentGateway } from "../../../lib/membershipPgCheckout.js";
import { canShowInAppPaymentUi } from "../../../lib/playStorePolicy.js";
import { verifyReferralCode } from "../../../lib/referralVerifyApi.js";
import {
  fetchMembershipAccess,
  clearMembershipAccessCache
} from "../../../lib/membershipAccessGuard.js";

export type CheckoutPlanId = "paid" | "dcc_addon" | "b2b";

type Props = {
  user?: { email?: string; loginId?: string } | null;
  onLoginClick?: () => void;
  onNavigate?: (view: string) => void;
  initialPlanId?: string | null;
};

type AccessSnap = {
  hasPrimarySoho?: boolean;
  hasBroadcastAddon?: boolean;
  hasDccAddon?: boolean;
  isOfficialOrg?: boolean;
  adminCompApproved?: boolean;
  hasB2bLine?: boolean;
};

const PLAN_TABS: {
  id: CheckoutPlanId;
  tab: string;
  name: string;
  basePrice: number;
  blurb: string;
  bullets: string[];
  allowsReferral: boolean;
  accent: "blue" | "violet" | "amber";
}[] = [
  {
    id: "paid",
    tab: "개인 유료",
    name: "개인 유료 (1개월)",
    basePrice: PRICE_PERSONAL_PAID_MONTHLY_KRW,
    blurb: "기본·보호 · 쇼케이스/BGM 광고 없음 · 띠배너 노출",
    bullets: [
      "쇼케이스 자동 해금 · BGM 광고 없음",
      "띠배너 광고는 유료 회원도 노출",
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ],
    allowsReferral: true,
    accent: "blue"
  },
  {
    id: "dcc_addon",
    tab: "DCC 추가",
    name: "DCC 추가결제 (기존 유료 회원)",
    basePrice: PRICE_DCC_ADDON_MONTHLY_KRW,
    blurb: "이미 개인 유료(2,200원)를 이용 중인 회원의 DCC 단독 추가",
    bullets: [
      "디지털 인증명함(DCC)만 추가",
      "본 요금제 이용 기간에 연동 · 중복 결제 방지",
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ],
    allowsReferral: false,
    accent: "violet"
  },
  {
    id: "b2b",
    tab: "공식·기업",
    name: "공식 기관·기업 (1개월)",
    basePrice: PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    blurb: "공식 배지·DCC·커스텀 배너·외부 링크 포함",
    bullets: [
      "DCC 기본 포함 (추가 옵션 불필요)",
      "발신 커스텀 배너 / 수신 구글 띠배너",
      "지자체·복지기관 무상 지원은 관리자 승인 시 0원",
      PERIOD_EXPIRY_BENEFIT_NOTICE_KO
    ],
    allowsReferral: true,
    accent: "amber"
  }
];

const CHECKOUT_PLAN_KEY = "vlue_checkout_plan";

function normalizePlanId(raw?: string | null): CheckoutPlanId {
  const id = String(raw || "").trim().toLowerCase();
  if (
    id === "dcc_addon" ||
    id === "dcc" ||
    id === "extension_line" ||
    id === "extension" ||
    id === "line"
  ) {
    return "dcc_addon";
  }
  if (
    id === "b2b" ||
    id === "business" ||
    id === "b2b_admin" ||
    id === "official" ||
    id === "official_org"
  ) {
    return "b2b";
  }
  return "paid";
}

function readStoredPlan(): CheckoutPlanId {
  try {
    return normalizePlanId(sessionStorage.getItem(CHECKOUT_PLAN_KEY));
  } catch {
    return "paid";
  }
}

export function persistCheckoutPlan(planId: string) {
  const id = normalizePlanId(planId);
  try {
    sessionStorage.setItem(CHECKOUT_PLAN_KEY, id);
  } catch {
    /* ignore */
  }
  return id;
}

/**
 * 정식 출시 체크아웃 — 개인 2,200 · +DCC 옵션 3,300 · DCC단독 1,100 · 공식 14,100/0
 */
export default function MembershipCheckoutPage({
  user,
  onLoginClick,
  onNavigate,
  initialPlanId
}: Props) {
  const [planId, setPlanId] = useState<CheckoutPlanId>(() =>
    normalizePlanId(initialPlanId || readStoredPlan())
  );
  const [withDccAddon, setWithDccAddon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [referralInput, setReferralInput] = useState("");
  const [referralApplied, setReferralApplied] = useState(false);
  const [referralFeedback, setReferralFeedback] = useState("");
  const [referralVerifying, setReferralVerifying] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [access, setAccess] = useState<AccessSnap | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const playGuard = !canShowInAppPaymentUi();

  useEffect(() => {
    if (!initialPlanId) return;
    const next = normalizePlanId(initialPlanId);
    setPlanId(next);
    persistCheckoutPlan(next);
  }, [initialPlanId]);

  useEffect(() => {
    if (!user) {
      setAccess(null);
      return;
    }
    let cancelled = false;
    setAccessLoading(true);
    clearMembershipAccessCache();
    fetchMembershipAccess({ force: true })
      .then((snap) => {
        if (!cancelled) setAccess(snap || null);
      })
      .catch(() => {
        if (!cancelled) setAccess(null);
      })
      .finally(() => {
        if (!cancelled) setAccessLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const plan = useMemo(
    () => PLAN_TABS.find((p) => p.id === planId) || PLAN_TABS[0],
    [planId]
  );

  const alreadyHasDcc = Boolean(
    access?.hasDccAddon || access?.hasBroadcastAddon || access?.isOfficialOrg || access?.hasB2bLine
  );
  const hasPersonalPaid = Boolean(access?.hasPrimarySoho || access?.hasB2bLine);
  const adminComp = Boolean(access?.adminCompApproved);
  const isOfficialPlan = planId === "b2b";
  const isDccOnlyPlan = planId === "dcc_addon";
  const isPersonalPlan = planId === "paid";

  /** 공식 + 관리자 무상 → 0원 */
  const payAmount = useMemo(() => {
    if (isOfficialPlan && adminComp) return 0;
    if (isOfficialPlan) return PRICE_OFFICIAL_ORG_MONTHLY_KRW;
    if (isDccOnlyPlan) return PRICE_DCC_ADDON_MONTHLY_KRW;
    if (isPersonalPlan && withDccAddon) return PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW;
    return PRICE_PERSONAL_PAID_MONTHLY_KRW;
  }, [isOfficialPlan, adminComp, isDccOnlyPlan, isPersonalPlan, withDccAddon]);

  const productKind = useMemo(() => {
    if (isOfficialPlan) return "official_org";
    if (isDccOnlyPlan) return "dcc_addon";
    if (isPersonalPlan && withDccAddon) return "personal_paid_with_dcc";
    return "personal_paid";
  }, [isOfficialPlan, isDccOnlyPlan, isPersonalPlan, withDccAddon]);

  const dccBlockedReason = useMemo(() => {
    if (!isDccOnlyPlan) return "";
    if (accessLoading) return "";
    if (!user) return "로그인 후 DCC 추가결제를 진행할 수 있습니다.";
    if (alreadyHasDcc) {
      return "이미 DCC가 적용된 계정입니다. 중복 결제는 불가합니다.";
    }
    if (!hasPersonalPaid) {
      return "DCC 단독 추가는 개인 유료(월 2,200원) 이용 회원만 가능합니다. 먼저 개인 유료를 결제해 주세요.";
    }
    return "";
  }, [isDccOnlyPlan, accessLoading, user, alreadyHasDcc, hasPersonalPaid]);

  const selectPlan = (id: CheckoutPlanId) => {
    setPlanId(id);
    persistCheckoutPlan(id);
    setWithDccAddon(false);
    setReferralApplied(false);
    setReferralFeedback("");
    setError("");
  };

  const applyReferral = useCallback(async () => {
    if (!plan.allowsReferral) return;
    setReferralFeedback("");
    setError("");
    const code = String(referralInput || "").trim();
    if (!code) {
      setReferralFeedback("전화번호 또는 VLUE 코드를 입력해 주세요.");
      setReferralApplied(false);
      return;
    }
    setReferralVerifying(true);
    try {
      const res = await verifyReferralCode(code);
      if (res?.valid) {
        setReferralApplied(true);
        const sponsor = res.sponsorDisplayName ? ` (${res.sponsorDisplayName}님)` : "";
        setReferralFeedback(
          `추천인이 확인되었습니다${sponsor}. ${REFERRAL_HELP_TOOLTIP_KO} (요금 할인 없음)`
        );
        return;
      }
      setReferralApplied(false);
      setReferralFeedback(res?.error || "유효하지 않은 추천인입니다.");
    } catch {
      setReferralApplied(false);
      setReferralFeedback("추천인 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setReferralVerifying(false);
    }
  }, [plan.allowsReferral, referralInput]);

  const clearReferral = useCallback(() => {
    setReferralInput("");
    setReferralApplied(false);
    setReferralFeedback("");
  }, []);

  const startPay = useCallback(async () => {
    setError("");
    if (playGuard) {
      setError("이 환경에서는 결제를 진행할 수 없습니다.");
      return;
    }
    if (!user) {
      onLoginClick?.();
      return;
    }
    if (isDccOnlyPlan && dccBlockedReason) {
      setError(dccBlockedReason);
      return;
    }
    if (isOfficialPlan && adminComp && payAmount === 0) {
      setError("관리자 무상 지원 계정입니다. 별도 결제 없이 권한이 유지됩니다.");
      return;
    }
    setBusy(true);
    try {
      await openPaymentGateway({
        tier: isOfficialPlan ? "b2b" : "paid",
        kind: productKind,
        amount: payAmount,
        billingCycle: "monthly",
        withDccAddon: isPersonalPlan ? withDccAddon : isDccOnlyPlan,
        referralCode:
          plan.allowsReferral && referralApplied && referralInput.trim()
            ? referralInput.trim()
            : null
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "결제 시작에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }, [
    playGuard,
    user,
    onLoginClick,
    isDccOnlyPlan,
    dccBlockedReason,
    isOfficialPlan,
    adminComp,
    payAmount,
    productKind,
    isPersonalPlan,
    withDccAddon,
    plan.allowsReferral,
    referralApplied,
    referralInput
  ]);

  const accentBorder =
    plan.accent === "violet"
      ? "border-violet-400 ring-violet-500/15"
      : plan.accent === "amber"
        ? "border-amber-400 ring-amber-500/15"
        : "border-primary-400 ring-primary-500/15";
  const accentBtn =
    plan.accent === "violet"
      ? "bg-violet-600 hover:bg-violet-700 shadow-violet-500/20"
      : plan.accent === "amber"
        ? "bg-amber-500 hover:bg-amber-400 text-slate-900 shadow-amber-400/20"
        : "bg-primary-600 hover:bg-primary-700 shadow-primary-500/20";

  const payDisabled = busy || playGuard || Boolean(dccBlockedReason) || (isOfficialPlan && adminComp);

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-blue-50/40 text-slate-900">
      <div className="relative overflow-hidden border-b border-slate-200/80 bg-white">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(900px 420px at 50% -20%, rgba(37,99,235,0.12), transparent 55%), radial-gradient(600px 280px at 85% 10%, rgba(14,165,233,0.08), transparent 50%)"
          }}
        />
        <div className="relative mx-auto max-w-3xl px-4 pb-12 pt-24 text-center sm:px-6">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-[11px] font-bold tracking-wide text-primary-700">
            <VlueBrandMark size={14} />
            VLUE MEMBERSHIP
          </div>
          <h1
            className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl"
            style={{ letterSpacing: "-0.04em" }}
          >
            요금제 선택 · 월간 결제
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-600">
            웹 PG(PortOne/KCP) 1개월 정기결제만 지원합니다. 연간 결제·추천인 요금 할인은 없습니다.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <div className="grid grid-cols-3 gap-2">
          {PLAN_TABS.map((p) => {
            const active = p.id === planId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPlan(p.id)}
                className={`rounded-xl border px-2 py-2.5 text-[12px] font-bold transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                {p.tab}
              </button>
            );
          })}
        </div>

        <div className={`mt-5 rounded-2xl border bg-white p-6 shadow-sm ring-2 ${accentBorder}`}>
          <p className="text-[15px] font-bold text-slate-800">{plan.name}</p>
          <p className="mt-1 text-[12px] text-slate-500">{plan.blurb}</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <span className="text-4xl font-black text-slate-900 tabular-nums">
              {payAmount.toLocaleString("ko-KR")}
            </span>
            <span className="pb-1 text-sm text-slate-500">원/월</span>
            {isOfficialPlan && adminComp ? (
              <span className="mb-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                관리자 무상 지원 0원
              </span>
            ) : null}
            {isPersonalPlan && withDccAddon ? (
              <span className="mb-1 rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">
                개인 2,200 + DCC 1,100
              </span>
            ) : null}
          </div>

          {isPersonalPlan ? (
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-violet-200 bg-violet-50/70 px-3.5 py-3">
              <input
                type="checkbox"
                checked={withDccAddon}
                onChange={(e) => setWithDccAddon(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-violet-300 text-violet-600"
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-bold text-violet-900">
                  DCC 추가 옵션 (+{PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원/월)
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-violet-800/80">
                  체크 시 총{" "}
                  <strong>{PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원/월</strong>
                  · 해제 시{" "}
                  <strong>{PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원/월</strong>
                </span>
              </span>
            </label>
          ) : null}

          {isOfficialPlan ? (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] font-semibold text-amber-900">
              DCC는 본 요금제에 기본 포함됩니다. 추가 옵션 체크는 필요하지 않습니다.
              {adminComp
                ? " 현재 계정은 관리자 무상 지원(0원)으로 확인되었습니다."
                : ""}
            </p>
          ) : null}

          {isDccOnlyPlan && dccBlockedReason ? (
            <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] font-semibold text-rose-800">
              {dccBlockedReason}
            </p>
          ) : null}

          <ul className="mt-4 space-y-2">
            {plan.bullets.map((b) => (
              <li key={b} className="flex gap-2 text-[13px] text-slate-700">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {plan.allowsReferral ? (
            <>
              <label
                className="flex items-center gap-1.5 text-[12px] font-bold text-slate-600"
                htmlFor="checkout-referral"
              >
                추천인 (전화번호 또는 VLUE 코드 · 선택)
                <button
                  type="button"
                  aria-label="추천인 도움말"
                  onClick={() => setHelpOpen((v) => !v)}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-slate-500"
                >
                  <HelpCircle className="h-3 w-3" />
                </button>
              </label>
              {helpOpen ? (
                <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-semibold text-amber-900">
                  {REFERRAL_HELP_TOOLTIP_KO}
                </p>
              ) : null}
              <div className="mt-2 flex gap-2">
                <input
                  id="checkout-referral"
                  type="text"
                  value={referralInput}
                  onChange={(e) => {
                    setReferralInput(e.target.value);
                    if (referralApplied) {
                      setReferralApplied(false);
                      setReferralFeedback("");
                    }
                  }}
                  placeholder="010… 또는 VLUE 코드"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[14px] font-semibold text-slate-900 outline-none focus:border-primary-400 focus:ring-2 focus:ring-primary-500/20"
                  autoComplete="off"
                />
                {referralApplied ? (
                  <button
                    type="button"
                    onClick={clearReferral}
                    className="shrink-0 rounded-xl border border-slate-200 px-3 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-50"
                  >
                    해제
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={referralVerifying || !referralInput.trim()}
                    onClick={() => void applyReferral()}
                    className="shrink-0 rounded-xl bg-slate-900 px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-45 hover:bg-slate-800"
                  >
                    {referralVerifying ? "확인 중…" : "확인"}
                  </button>
                )}
              </div>
              {referralFeedback ? (
                <p
                  className={`mt-2 text-[12px] font-semibold ${
                    referralApplied ? "text-emerald-700" : "text-rose-600"
                  }`}
                >
                  {referralFeedback}
                </p>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">
                  추천인 입력은 선택이며 결제 금액에는 영향을 주지 않습니다.
                </p>
              )}
            </>
          ) : (
            <p className="text-[12px] font-semibold text-slate-500">
              이 상품은 추천인 입력이 필요하지 않습니다.
            </p>
          )}

          <div className="mt-5 space-y-2 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-bold text-slate-500">결제 예정 금액 (1개월)</p>
                <p className="text-xl font-black text-slate-900 tabular-nums">
                  {payAmount.toLocaleString("ko-KR")}원
                  <span className="ml-1 text-sm font-semibold text-slate-500">/월</span>
                </p>
                {isPersonalPlan ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {withDccAddon
                      ? `구성: 개인 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")} + DCC ${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}`
                      : `구성: 개인 유료 ${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원 단독`}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                disabled={payDisabled}
                onClick={() => void startPay()}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-[14px] font-extrabold text-white shadow-md disabled:opacity-45 ${accentBtn}`}
              >
                <Lock className="h-4 w-4" />
                {busy
                  ? "결제창 여는 중…"
                  : isOfficialPlan && adminComp
                    ? "무상 지원 적용 중"
                    : user
                      ? "월간 정기결제 계속하기"
                      : "로그인 후 결제"}
              </button>
            </div>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-slate-600">
              {PERIOD_EXPIRY_BENEFIT_NOTICE_KO}
            </p>
          </div>

          {error ? <p className="mt-3 text-[12px] font-bold text-rose-600">{error}</p> : null}
          <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
            <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-600" />
            포트원(KCP) 월간 정기·단건 결제만 지원합니다. 결제 완료 시 계정 권한이 앱에 반영됩니다.
          </p>
          {onNavigate ? (
            <button
              type="button"
              className="mt-4 text-[12px] font-semibold text-primary-600 underline"
              onClick={() => onNavigate("pricing")}
            >
              요금제 안내로 돌아가기
            </button>
          ) : null}
        </div>
      </div>
    </main>
  );
}
