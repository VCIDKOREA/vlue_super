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
    id === "official_org" ||
    id === "공식계정"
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
 * 장바구니형 멤버십 체크아웃
 * — 개인 2,200 · DCC +1,100(단독 불가) · 공식계정 14,100/0 · 월간만
 */
export default function MembershipCheckoutPage({
  user,
  onLoginClick,
  onNavigate,
  initialPlanId
}: Props) {
  const [cartPersonal, setCartPersonal] = useState(true);
  const [cartDcc, setCartDcc] = useState(false);
  const [cartOfficial, setCartOfficial] = useState(false);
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

  const personalActive = Boolean(access?.hasPrimarySoho);
  const dccActive = Boolean(access?.hasDccAddon || access?.hasBroadcastAddon);
  const officialActive = Boolean(
    access?.isOfficialOrg || access?.hasB2bLine || access?.adminCompApproved
  );
  const adminComp = Boolean(access?.adminCompApproved);

  /** 초기 진입 플랜 → 장바구니 기본 선택 */
  useEffect(() => {
    const seed = normalizePlanId(initialPlanId || readStoredPlan());
    persistCheckoutPlan(seed);
    if (seed === "b2b") {
      setCartOfficial(true);
      setCartPersonal(false);
      setCartDcc(false);
    } else if (seed === "dcc_addon") {
      setCartOfficial(false);
      setCartPersonal(false);
      setCartDcc(true);
    } else {
      setCartOfficial(false);
      setCartPersonal(true);
      setCartDcc(false);
    }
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

  /** 이용중이면 해당 카트 항목은 선택 해제·비활성 */
  useEffect(() => {
    if (personalActive) setCartPersonal(false);
    if (dccActive) setCartDcc(false);
    if (officialActive) setCartOfficial(false);
  }, [personalActive, dccActive, officialActive]);

  /** DCC는 개인 유료 이용중 또는 장바구니에 개인 유료가 같이 있을 때만 */
  const dccEligible = personalActive || cartPersonal;
  const dccStandaloneAddon = personalActive && !cartPersonal && cartDcc;
  const bundleCheckout = cartPersonal && cartDcc && !personalActive;

  const payAmount = useMemo(() => {
    if (cartOfficial) {
      if (adminComp) return 0;
      return PRICE_OFFICIAL_ORG_MONTHLY_KRW;
    }
    if (dccStandaloneAddon) return PRICE_DCC_ADDON_MONTHLY_KRW;
    if (bundleCheckout) return PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW;
    if (cartPersonal) return PRICE_PERSONAL_PAID_MONTHLY_KRW;
    if (cartDcc && personalActive) return PRICE_DCC_ADDON_MONTHLY_KRW;
    return 0;
  }, [cartOfficial, adminComp, dccStandaloneAddon, bundleCheckout, cartPersonal, cartDcc, personalActive]);

  const productKind = useMemo(() => {
    if (cartOfficial) return "official_org";
    if (dccStandaloneAddon || (cartDcc && personalActive && !cartPersonal)) return "dcc_addon";
    if (bundleCheckout) return "personal_paid_with_dcc";
    return "personal_paid";
  }, [cartOfficial, dccStandaloneAddon, cartDcc, personalActive, cartPersonal, bundleCheckout]);

  const allowsReferral = cartOfficial || (cartPersonal && !dccStandaloneAddon);

  const selectionError = useMemo(() => {
    if (accessLoading) return "";
    if (cartOfficial && cartPersonal) {
      return "공식계정은 개인 유료와 별도 구독입니다. 한 번에 하나만 결제해 주세요.";
    }
    if (cartOfficial && cartDcc) {
      return "공식계정에는 DCC가 포함됩니다. DCC 추가를 함께 선택할 수 없습니다.";
    }
    if (cartDcc && !dccEligible) {
      return "DCC 추가는 개인 유료(월 2,200원) 이용 중이거나, 장바구니에 개인 유료를 함께 담은 경우에만 가능합니다.";
    }
    if (cartDcc && dccActive) {
      return "이미 DCC를 이용 중입니다. 중복 결제는 불가합니다.";
    }
    if (!cartOfficial && !cartPersonal && !cartDcc) {
      return "결제할 상품을 장바구니에서 선택해 주세요.";
    }
    return "";
  }, [
    accessLoading,
    cartOfficial,
    cartPersonal,
    cartDcc,
    dccEligible,
    dccActive
  ]);

  const applyReferral = useCallback(async () => {
    if (!allowsReferral) return;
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
  }, [allowsReferral, referralInput]);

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
    if (selectionError) {
      setError(selectionError);
      return;
    }
    if (cartOfficial && adminComp && payAmount === 0) {
      setError("관리자 무상 지원 계정입니다. 별도 결제 없이 권한이 유지됩니다.");
      return;
    }
    setBusy(true);
    try {
      persistCheckoutPlan(
        cartOfficial ? "b2b" : dccStandaloneAddon || (cartDcc && personalActive) ? "dcc_addon" : "paid"
      );
      await openPaymentGateway({
        tier: cartOfficial ? "b2b" : "paid",
        kind: productKind,
        amount: payAmount,
        billingCycle: "monthly",
        withDccAddon: Boolean(bundleCheckout || dccStandaloneAddon || (cartDcc && personalActive)),
        referralCode:
          allowsReferral && referralApplied && referralInput.trim()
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
    selectionError,
    cartOfficial,
    adminComp,
    payAmount,
    productKind,
    bundleCheckout,
    dccStandaloneAddon,
    cartDcc,
    personalActive,
    allowsReferral,
    referralApplied,
    referralInput
  ]);

  const payDisabled =
    busy ||
    playGuard ||
    Boolean(selectionError) ||
    (cartOfficial && adminComp) ||
    payAmount < 0;

  const CartRow = ({
    title,
    priceLabel,
    blurb,
    checked,
    disabled,
    inUse,
    onChange,
    accent
  }: {
    title: string;
    priceLabel: string;
    blurb: string;
    checked: boolean;
    disabled?: boolean;
    inUse?: boolean;
    onChange: (next: boolean) => void;
    accent: string;
  }) => (
    <label
      className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition ${
        inUse
          ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-80"
          : checked
            ? accent
            : "cursor-pointer border-slate-200 bg-white hover:border-slate-300"
      } ${disabled && !inUse ? "cursor-not-allowed opacity-55" : ""}`}
    >
      <input
        type="checkbox"
        checked={inUse ? true : checked}
        disabled={Boolean(disabled || inUse)}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-bold text-slate-900">{title}</span>
          {inUse ? (
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">
              이용중
            </span>
          ) : null}
          <span className="ml-auto text-[13px] font-black tabular-nums text-slate-900">
            {priceLabel}
          </span>
        </span>
        <span className="mt-1 block text-[11px] leading-relaxed text-slate-600">{blurb}</span>
      </span>
    </label>
  );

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
            멤버십 장바구니 · 월간 결제
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-600">
            웹 PG(PortOne/KCP) 월 정기결제만 지원합니다. 연간 결제는 없습니다.
            DCC는 단독 가입이 불가하며, 개인 유료와 함께 담거나 이용 중일 때 추가할 수 있습니다.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-[13px] font-black uppercase tracking-wide text-slate-500">
            장바구니 선택
          </h2>
          <div className="mt-3 space-y-2.5">
            <CartRow
              title="개인 유료"
              priceLabel={`${PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원/월`}
              blurb="기본·보호 · 쇼케이스/BGM 광고 없음 · 띠배너 노출 (VAT 포함)"
              checked={cartPersonal}
              inUse={personalActive}
              disabled={cartOfficial}
              accent="border-primary-300 bg-primary-50/80 ring-1 ring-primary-200"
              onChange={(next) => {
                setCartPersonal(next);
                setCartOfficial(false);
                if (!next && !personalActive) setCartDcc(false);
                setError("");
              }}
            />
            <CartRow
              title="DCC 추가"
              priceLabel={`+${PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원/월`}
              blurb={
                personalActive
                  ? "개인 유료 이용 중 · 별도 결제일·별도 정기결제로 추가 (단독 가입 불가)"
                  : cartPersonal
                    ? "개인 유료와 함께 담으면 월 3,300원 동시 결제"
                    : "개인 유료를 먼저 선택하거나, 이용 중인 계정에서만 추가 가능"
              }
              checked={cartDcc}
              inUse={dccActive}
              disabled={!dccEligible || cartOfficial || dccActive}
              accent="border-violet-300 bg-violet-50/80 ring-1 ring-violet-200"
              onChange={(next) => {
                setCartDcc(next);
                setCartOfficial(false);
                setError("");
              }}
            />
            <CartRow
              title="공식계정"
              priceLabel={
                adminComp
                  ? "0원/월"
                  : `${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원/월`
              }
              blurb={
                adminComp
                  ? "관리자 무상 지원 적용 · 개인 계정과 별도 구독"
                  : "기관·기업·단체·사업자 · DCC·관리페이지 포함 · 개인과 별도 결제 (VAT 포함)"
              }
              checked={cartOfficial}
              inUse={officialActive}
              disabled={cartPersonal || cartDcc}
              accent="border-amber-300 bg-amber-50/80 ring-1 ring-amber-200"
              onChange={(next) => {
                setCartOfficial(next);
                if (next) {
                  setCartPersonal(false);
                  setCartDcc(false);
                }
                setError("");
              }}
            />
          </div>

          {adminComp && cartOfficial ? (
            <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-800">
              관리자 무상 지원 0원
            </p>
          ) : null}

          {dccStandaloneAddon ? (
            <p className="mt-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-[12px] font-semibold leading-relaxed text-violet-950">
              개인 유료와 결제일이 다른 상태에서 DCC만 추가합니다.{" "}
              <strong>합산 단일 빌링이 아니라</strong> 개인 유료·DCC가{" "}
              <strong>각각 별도 결제일·별도 월 정기결제</strong>로 갱신됩니다.
            </p>
          ) : null}

          {bundleCheckout ? (
            <p className="mt-3 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2.5 text-[12px] font-semibold text-primary-950">
              장바구니 합계{" "}
              <strong>
                {PRICE_PERSONAL_WITH_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원/월
              </strong>
              （개인 {PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")} + DCC{" "}
              {PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}）동시 결제
            </p>
          ) : null}

          {selectionError ? (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] font-semibold text-rose-800">
              {selectionError}
            </p>
          ) : null}
        </section>

        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {allowsReferral ? (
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
              이 결제 구성에는 추천인 입력이 필요하지 않습니다.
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
                <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                  {cartPersonal && !personalActive ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-600" />
                      개인 유료 {PRICE_PERSONAL_PAID_MONTHLY_KRW.toLocaleString("ko-KR")}원
                    </li>
                  ) : null}
                  {(cartDcc && !dccActive) || dccStandaloneAddon ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
                      DCC 추가 {PRICE_DCC_ADDON_MONTHLY_KRW.toLocaleString("ko-KR")}원
                      {dccStandaloneAddon ? " · 별도 결제일" : ""}
                    </li>
                  ) : null}
                  {cartOfficial && !officialActive ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      공식계정{" "}
                      {adminComp
                        ? "0원(무상)"
                        : `${PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원`}
                    </li>
                  ) : null}
                </ul>
              </div>
              <button
                type="button"
                disabled={payDisabled}
                onClick={() => void startPay()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-600 px-6 py-3 text-[14px] font-extrabold text-white shadow-md shadow-primary-500/20 hover:bg-primary-700 disabled:opacity-45"
              >
                <Lock className="h-4 w-4" />
                {busy
                  ? "결제창 여는 중…"
                  : cartOfficial && adminComp
                    ? "무상 지원 적용 중"
                    : user
                      ? "월간 정기결제 계속하기"
                      : "로그인 후 결제"}
              </button>
            </div>

            <div className="space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] font-semibold leading-relaxed text-slate-600">
              <p>월간 자동갱신(정기결제)입니다. 해지 전까지 매월 동일 주기로 청구됩니다.</p>
              <p>{PERIOD_EXPIRY_BENEFIT_NOTICE_KO}</p>
              {dccStandaloneAddon ? (
                <p className="text-violet-800">
                  DCC 추가분은 개인 유료와 다른 결제 주기로 자동갱신됩니다.
                </p>
              ) : null}
            </div>
          </div>

          {error ? <p className="mt-3 text-[12px] font-bold text-rose-600">{error}</p> : null}
          <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
            <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-600" />
            포트원(KCP) 월간 정기결제만 지원합니다. 결제 완료 시 계정 권한이 앱에 반영됩니다.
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
