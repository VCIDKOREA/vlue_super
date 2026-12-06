import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Lock, Shield, HelpCircle, Minus, Plus } from "lucide-react";
import { VlueBrandMark } from "../../../components/VlueBrandLogo.jsx";
import {
  MAX_FAMILY_MEMBERS,
  PRICE_PERSONAL_BASIC_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO,
  REFERRAL_HELP_TOOLTIP_KO,
  quoteFamilyAddonKrw,
  quotePersonalPlanWithFamilyKrw
} from "../../../lib/membershipBm.js";
import { openPaymentGateway } from "../../../lib/membershipPgCheckout.js";
import { canShowInAppPaymentUi } from "../../../lib/playStorePolicy.js";
import { verifyReferralCode } from "../../../lib/referralVerifyApi.js";
import {
  fetchMembershipAccess,
  clearMembershipAccessCache
} from "../../../lib/membershipAccessGuard.js";
import { fetchFamilyProtection } from "../../../lib/familyProtectionApi.js";

export type CheckoutPlanId = "basic" | "paid" | "b2b";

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
const CHECKOUT_FAMILY_KEY = "vlue_checkout_family_seats";

function normalizePlanId(raw?: string | null): CheckoutPlanId {
  const id = String(raw || "").trim().toLowerCase();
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
  if (
    id === "basic" ||
    id === "personal_basic" ||
    id === "personal_paid" ||
    id === "soho" ||
    id === "2200"
  ) {
    return "basic";
  }
  if (
    id === "paid" ||
    id === "personal_dcc" ||
    id === "dcc" ||
    id === "dcc_addon" ||
    id === "5600"
  ) {
    return "paid";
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

function readStoredFamilySeats(): number {
  try {
    const n = Number(sessionStorage.getItem(CHECKOUT_FAMILY_KEY) || 0);
    return Math.max(0, Math.min(MAX_FAMILY_MEMBERS, Math.floor(n) || 0));
  } catch {
    return 0;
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

function FamilyStepper({
  value,
  onChange,
  min = 0,
  max = MAX_FAMILY_MEMBERS,
  label = "가족보호 인원"
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label?: string;
}) {
  const seats = Math.max(min, Math.min(max, Number(value) || 0));
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-3">
      <p className="text-[11px] font-black text-violet-900">{label}</p>
      <div className="mt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          aria-label="인원 감소"
          disabled={seats <= min}
          onClick={() => onChange(Math.max(min, seats - 1))}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-200 bg-white disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <div className="min-w-[3.25rem] text-center">
          <p className="text-xl font-black tabular-nums text-slate-900">{seats}</p>
          <p className="text-[10px] font-bold text-violet-700">명</p>
        </div>
        <button
          type="button"
          aria-label="인원 증가"
          disabled={seats >= max}
          onClick={() => onChange(Math.min(max, seats + 1))}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-200 bg-white disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-1.5 text-center text-[11px] font-semibold text-violet-800">
        +{quoteFamilyAddonKrw(seats).toLocaleString("ko-KR")}원
        <span className="font-medium text-violet-600">
          {" "}
          (인당 {PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원)
        </span>
      </p>
    </div>
  );
}

/**
 * 장바구니형 멤버십 체크아웃
 * — 기본 2,200 · 개인 DCC 5,600 · 가족 인당 700 · 공식 14,100 · 월간만
 */
export default function MembershipCheckoutPage({
  user,
  onLoginClick,
  onNavigate,
  initialPlanId
}: Props) {
  const [plan, setPlan] = useState<CheckoutPlanId>("paid");
  const [familySeats, setFamilySeats] = useState(0);
  const [addFamilySeats, setAddFamilySeats] = useState(1);
  /** 가족보호 대상 전화번호 (인원수에 맞춤) — 결제 후 회원대조/예비회원 초대 */
  const [familyDrafts, setFamilyDrafts] = useState<Array<{ name: string; phone: string }>>([]);
  const [draftHints, setDraftHints] = useState<Record<number, string>>({});
  const syncDraftSlots = useCallback((count: number) => {
    const n = Math.max(0, Math.min(MAX_FAMILY_MEMBERS, count));
    setFamilyDrafts((prev) => {
      const next = prev.slice(0, n);
      while (next.length < n) next.push({ name: "", phone: "" });
      return next;
    });
  }, []);
  const updateDraft = useCallback((idx: number, key: "name" | "phone", value: string) => {
    setFamilyDrafts((prev) => prev.map((s, i) => (i === idx ? { ...s, [key]: value } : s)));
    setDraftHints((h) => {
      const copy = { ...h };
      delete copy[idx];
      return copy;
    });
  }, []);
  const lookupDraftPhone = useCallback(async (idx: number, phone: string) => {
    const q = String(phone || "").replace(/\D/g, "");
    if (q.length < 10) return;
    try {
      const { lookupFamilyInviteCandidates } = await import("../../../lib/familyProtectionApi.js");
      const data = await lookupFamilyInviteCandidates(phone);
      const hit = Array.isArray(data?.candidates) && data.candidates.length > 0;
      setDraftHints((h) => ({
        ...h,
        [idx]: hit
          ? `회원 확인 · ${data.candidates[0]?.displayName || data.candidates[0]?.publicHandle || "연결 가능"}`
          : "비회원 · 결제 후 초대/예비회원으로 저장됩니다"
      }));
    } catch {
      setDraftHints((h) => ({
        ...h,
        [idx]: "조회 불가 · 결제 후 초대 흐름으로 진행됩니다"
      }));
    }
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [referralInput, setReferralInput] = useState("");
  const [referralApplied, setReferralApplied] = useState(false);
  const [referralFeedback, setReferralFeedback] = useState("");
  const [referralVerifying, setReferralVerifying] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [access, setAccess] = useState<AccessSnap | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [activeFamilySlots, setActiveFamilySlots] = useState(0);
  const playGuard = !canShowInAppPaymentUi();

  const personalActive = Boolean(access?.hasPrimarySoho);
  const dccActive = Boolean(access?.hasDccAddon || access?.hasBroadcastAddon);
  const officialActive = Boolean(
    access?.isOfficialOrg || access?.hasB2bLine || access?.adminCompApproved
  );
  const adminComp = Boolean(access?.adminCompApproved);
  const isActiveMember = personalActive || officialActive;

  const activePlanLabel = officialActive
    ? "공식계정"
    : dccActive
      ? "개인 DCC"
      : personalActive
        ? "기본"
        : "";
  const activePlanKrw = officialActive
    ? PRICE_OFFICIAL_ORG_MONTHLY_KRW
    : dccActive
      ? PRICE_PERSONAL_DCC_MONTHLY_KRW
      : personalActive
        ? PRICE_PERSONAL_BASIC_MONTHLY_KRW
        : 0;

  useEffect(() => {
    const seed = normalizePlanId(initialPlanId || readStoredPlan());
    persistCheckoutPlan(seed);
    setPlan(seed);
    const seats = readStoredFamilySeats();
    setFamilySeats(seats);
    syncDraftSlots(seats);
  }, [initialPlanId, syncDraftSlots]);

  useEffect(() => {
    if (!user) {
      setAccess(null);
      setActiveFamilySlots(0);
      return;
    }
    let cancelled = false;
    setAccessLoading(true);
    clearMembershipAccessCache();
    Promise.all([
      fetchMembershipAccess({ force: true }),
      fetchFamilyProtection().catch(() => null)
    ])
      .then(([snap, fp]) => {
        if (cancelled) return;
        setAccess(snap || null);
        const slots = fp?.memberSlots || fp?.slots || {};
        const active = Math.max(
          0,
          Number(slots.activeFamilySlots ?? slots.activeFamilySeatCount ?? 0) || 0
        );
        const wards = Math.max(0, Number(slots.wardCount ?? 0) || 0);
        setActiveFamilySlots(Math.max(active, wards));
      })
      .catch(() => {
        if (!cancelled) {
          setAccess(null);
          setActiveFamilySlots(0);
        }
      })
      .finally(() => {
        if (!cancelled) setAccessLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const remainingFamilyCapacity = Math.max(0, MAX_FAMILY_MEMBERS - activeFamilySlots);

  const baseKrw = useMemo(() => {
    if (plan === "b2b") return adminComp ? 0 : PRICE_OFFICIAL_ORG_MONTHLY_KRW;
    if (plan === "basic") return PRICE_PERSONAL_BASIC_MONTHLY_KRW;
    return PRICE_PERSONAL_DCC_MONTHLY_KRW;
  }, [plan, adminComp]);

  const payAmount = useMemo(() => {
    if (isActiveMember && !officialActive && personalActive) {
      return quoteFamilyAddonKrw(addFamilySeats);
    }
    if (plan === "b2b") return baseKrw;
    return quotePersonalPlanWithFamilyKrw(baseKrw, familySeats);
  }, [
    isActiveMember,
    officialActive,
    personalActive,
    addFamilySeats,
    plan,
    baseKrw,
    familySeats
  ]);

  const productKind = useMemo(() => {
    if (isActiveMember && personalActive && !officialActive) return "family_addon";
    if (plan === "b2b") return "official_org";
    if (plan === "basic") {
      return familySeats > 0 ? "personal_basic_with_family" : "personal_basic";
    }
    return familySeats > 0 ? "personal_dcc_with_family" : "personal_dcc";
  }, [isActiveMember, personalActive, officialActive, plan, familySeats]);

  const allowsReferral = !isActiveMember && (plan === "b2b" || plan === "basic" || plan === "paid");

  const selectionError = useMemo(() => {
    if (accessLoading) return "";
    if (isActiveMember && personalActive && !officialActive) {
      if (remainingFamilyCapacity <= 0) {
        return `가족보호 대상자는 최대 ${MAX_FAMILY_MEMBERS}명까지입니다.`;
      }
      if (addFamilySeats < 1) return "추가할 가족 인원을 1명 이상 선택해 주세요.";
      return "";
    }
    if (isActiveMember && officialActive) {
      return "공식계정 이용 중입니다. 개인 플랜·가족 옵션은 개인 계정에서 이용해 주세요.";
    }
    return "";
  }, [
    accessLoading,
    isActiveMember,
    personalActive,
    officialActive,
    remainingFamilyCapacity,
    addFamilySeats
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
    if (plan === "b2b" && adminComp && payAmount === 0) {
      setError("관리자 무상 지원 계정입니다. 별도 결제 없이 권한이 유지됩니다.");
      return;
    }
    if (payAmount < 1) {
      setError("결제 금액이 없습니다.");
      return;
    }
    setBusy(true);
    try {
      const seatsToCharge =
        isActiveMember && personalActive ? addFamilySeats : familySeats;
      const drafts = familyDrafts
        .slice(0, seatsToCharge)
        .map((s) => ({ name: String(s.name || "").trim(), phone: String(s.phone || "").trim() }))
        .filter((s) => s.phone.replace(/\D/g, "").length >= 10);
      try {
        sessionStorage.setItem(CHECKOUT_FAMILY_KEY, String(seatsToCharge));
        if (seatsToCharge > 0) {
          sessionStorage.setItem(
            "vlue_v2_pay_family_seats",
            JSON.stringify({
              kind:
                productKind === "family_addon" || String(productKind).includes("with_family")
                  ? productKind === "family_addon"
                    ? "family_addon"
                    : productKind
                  : "family_addon",
              seatCount: seatsToCharge,
              drafts,
              amount: quoteFamilyAddonKrw(seatsToCharge)
            })
          );
        }
      } catch {
        /* ignore */
      }
      persistCheckoutPlan(plan);
      await openPaymentGateway({
        tier: plan === "b2b" ? "b2b" : "paid",
        kind: productKind,
        amount: payAmount,
        billingCycle: "monthly",
        withDccAddon: plan === "paid" || plan === "b2b",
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
    plan,
    adminComp,
    payAmount,
    isActiveMember,
    personalActive,
    addFamilySeats,
    familySeats,
    familyDrafts,
    productKind,
    allowsReferral,
    referralApplied,
    referralInput
  ]);

  const payDisabled =
    busy ||
    playGuard ||
    Boolean(selectionError) ||
    (plan === "b2b" && adminComp) ||
    payAmount < 1;

  /** 이용중 — 가족 추가 결제 화면 */
  if (user && isActiveMember && personalActive && !officialActive) {
    return (
      <main className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-blue-50/40 text-slate-900">
        <div className="relative overflow-hidden border-b border-slate-200/80 bg-white">
          <div className="relative mx-auto max-w-3xl px-4 pb-10 pt-24 text-center sm:px-6">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold tracking-wide text-emerald-800">
              <VlueBrandMark size={14} />
              현재 사용 중
            </div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
              이용권 · 가족 인원 추가
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-600">
              이미 이용 중인 플랜입니다. 가족보호 인원을 추가하면 인당{" "}
              {PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원이 즉시
              결제됩니다.
            </p>
          </div>
        </div>

        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 space-y-4">
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-sm sm:p-6">
            <p className="text-[11px] font-black uppercase tracking-wide text-emerald-800">
              현재 이용 플랜
            </p>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xl font-black text-slate-900">{activePlanLabel}</p>
                <p className="text-[13px] font-semibold text-slate-600">
                  월 {activePlanKrw.toLocaleString("ko-KR")}원 · 1개월 이용권
                </p>
              </div>
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-black text-white">
                사용 중
              </span>
            </div>
            <p className="mt-3 text-[13px] font-semibold text-slate-700">
              기존 가족보호 인원{" "}
              <strong className="tabular-nums">{activeFamilySlots}</strong>명 / 최대{" "}
              {MAX_FAMILY_MEMBERS}명
            </p>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-[13px] font-black uppercase tracking-wide text-slate-500">
              추가 인원 선택
            </h2>
            <div className="mt-3">
              <FamilyStepper
                value={addFamilySeats}
                min={1}
                max={Math.max(1, remainingFamilyCapacity)}
                onChange={(n) => {
                  setAddFamilySeats(n);
                  syncDraftSlots(n);
                }}
                label="추가할 가족 인원"
              />
            </div>
            {addFamilySeats > 0 ? (
              <div className="mt-3 space-y-2 rounded-xl border border-dashed border-violet-300 bg-white/80 p-3">
                <p className="text-[11px] font-black text-violet-900">
                  가족보호 대상 전화번호 (인원 {addFamilySeats}명)
                </p>
                <p className="text-[10px] font-semibold text-violet-700">
                  회원은 DB 대조 후 연결 · 비회원은 초대 안내 및 예비회원으로 저장됩니다.
                </p>
                {familyDrafts.slice(0, addFamilySeats).map((slot, idx) => (
                  <div key={`add-draft-${idx}`} className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={slot.name}
                      onChange={(e) => updateDraft(idx, "name", e.target.value)}
                      placeholder={`${idx + 1}번 이름 (선택)`}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[13px] font-semibold outline-none focus:border-violet-400"
                    />
                    <input
                      type="tel"
                      value={slot.phone}
                      onChange={(e) => updateDraft(idx, "phone", e.target.value)}
                      onBlur={() => void lookupDraftPhone(idx, slot.phone)}
                      placeholder="010-0000-0000"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[13px] font-semibold outline-none focus:border-violet-400"
                    />
                    {draftHints[idx] ? (
                      <p className="sm:col-span-2 text-[10px] font-bold text-slate-600">{draftHints[idx]}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {remainingFamilyCapacity <= 0 ? (
              <p className="mt-3 text-[12px] font-semibold text-rose-600">
                이미 최대 인원({MAX_FAMILY_MEMBERS}명)까지 등록되어 있습니다.
              </p>
            ) : null}
            {selectionError ? (
              <p className="mt-3 text-[12px] font-semibold text-rose-600">{selectionError}</p>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
              <div>
                <p className="text-[12px] font-bold text-slate-500">추가 결제 금액</p>
                <p className="text-xl font-black tabular-nums text-slate-900">
                  {payAmount.toLocaleString("ko-KR")}원
                </p>
              </div>
              <button
                type="button"
                disabled={payDisabled}
                onClick={() => void startPay()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-[14px] font-extrabold text-white shadow-md disabled:opacity-45"
              >
                <Lock className="h-4 w-4" />
                {busy ? "결제창 여는 중…" : "추가 인원 결제"}
              </button>
            </div>
            {error ? <p className="mt-3 text-[12px] font-bold text-rose-600">{error}</p> : null}
            <p className="mt-3 text-[11px] font-semibold leading-relaxed text-slate-500">
              {PERIOD_EXPIRY_BENEFIT_NOTICE_KO}
            </p>
            {onNavigate ? (
              <button
                type="button"
                className="mt-4 text-[12px] font-semibold text-primary-600 underline"
                onClick={() => onNavigate("family")}
              >
                가족보호 관리로 이동
              </button>
            ) : null}
          </section>
        </div>
      </main>
    );
  }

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
            기본 {PRICE_PERSONAL_BASIC_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 개인 DCC{" "}
            {PRICE_PERSONAL_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 가족보호 인당{" "}
            {PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 공식계정{" "}
            {PRICE_OFFICIAL_ORG_MONTHLY_KRW.toLocaleString("ko-KR")}원. 웹 PG 월 정기결제만
            지원합니다.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-[13px] font-black uppercase tracking-wide text-slate-500">
            플랜 선택
          </h2>
          <div className="mt-3 space-y-2.5">
            {(
              [
                {
                  id: "basic" as const,
                  title: "기본",
                  price: PRICE_PERSONAL_BASIC_MONTHLY_KRW,
                  blurb: "기본·보호 · 쇼케이스/BGM 광고 없음 · 가족보호 옵션 선택 가능",
                  accent: "border-sky-300 bg-sky-50/80 ring-1 ring-sky-200"
                },
                {
                  id: "paid" as const,
                  title: "개인 DCC",
                  price: PRICE_PERSONAL_DCC_MONTHLY_KRW,
                  blurb: "디지털 신원(DCC) · 가족보호 관리자 포함 · 가족보호 옵션 선택 가능",
                  accent: "border-primary-300 bg-primary-50/80 ring-1 ring-primary-200"
                },
                {
                  id: "b2b" as const,
                  title: "공식계정",
                  price: adminComp ? 0 : PRICE_OFFICIAL_ORG_MONTHLY_KRW,
                  blurb: adminComp
                    ? "관리자 무상 지원 적용 · 개인 계정과 별도 구독"
                    : "기관·기업·단체·사업자 · DCC·관리페이지 포함",
                  accent: "border-amber-300 bg-amber-50/80 ring-1 ring-amber-200"
                }
              ] as const
            ).map((row) => {
              const checked = plan === row.id;
              const inUse =
                (row.id === "basic" && personalActive && !dccActive) ||
                (row.id === "paid" && dccActive) ||
                (row.id === "b2b" && officialActive);
              return (
                <label
                  key={row.id}
                  className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition ${
                    inUse
                      ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-80"
                      : checked
                        ? row.accent
                        : "cursor-pointer border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="checkout-plan"
                    checked={checked}
                    disabled={Boolean(inUse)}
                    onChange={() => {
                      setPlan(row.id);
                      persistCheckoutPlan(row.id);
                      setError("");
                    }}
                    className="mt-1 h-4 w-4 shrink-0 border-slate-300"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-bold text-slate-900">{row.title}</span>
                      {inUse ? (
                        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">
                          이용중
                        </span>
                      ) : null}
                      <span className="ml-auto text-[13px] font-black tabular-nums text-slate-900">
                        {row.price.toLocaleString("ko-KR")}원/월
                      </span>
                    </span>
                    <span className="mt-1 block text-[11px] leading-relaxed text-slate-600">
                      {row.blurb}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          {plan === "basic" || plan === "paid" ? (
            <div className="mt-4">
              <FamilyStepper
                value={familySeats}
                onChange={(n) => {
                  setFamilySeats(n);
                  syncDraftSlots(n);
                  try {
                    sessionStorage.setItem(CHECKOUT_FAMILY_KEY, String(n));
                  } catch {
                    /* ignore */
                  }
                }}
                label="가족보호 옵션 (선택)"
              />
              {familySeats > 0 ? (
                <div className="mt-3 space-y-2 rounded-xl border border-dashed border-violet-300 bg-white/90 p-3">
                  <p className="text-[11px] font-black text-violet-900">
                    가족보호 대상 전화번호 (인원 {familySeats}명)
                  </p>
                  <p className="text-[10px] font-semibold text-violet-700">
                    등록 회원이면 가족보호로 대조·연결하고, 비회원이면 초대 안내와 예비회원 DB에 저장합니다.
                  </p>
                  {familyDrafts.slice(0, familySeats).map((slot, idx) => (
                    <div key={`new-draft-${idx}`} className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={slot.name}
                        onChange={(e) => updateDraft(idx, "name", e.target.value)}
                        placeholder={`${idx + 1}번 이름 (선택)`}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[13px] font-semibold outline-none focus:border-violet-400"
                      />
                      <input
                        type="tel"
                        value={slot.phone}
                        onChange={(e) => updateDraft(idx, "phone", e.target.value)}
                        onBlur={() => void lookupDraftPhone(idx, slot.phone)}
                        placeholder="010-0000-0000"
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[13px] font-semibold outline-none focus:border-violet-400"
                      />
                      {draftHints[idx] ? (
                        <p className="sm:col-span-2 text-[10px] font-bold text-slate-600">{draftHints[idx]}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {adminComp && plan === "b2b" ? (
            <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-800">
              관리자 무상 지원 0원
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
                  {plan === "basic" ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                      기본 {PRICE_PERSONAL_BASIC_MONTHLY_KRW.toLocaleString("ko-KR")}원
                    </li>
                  ) : null}
                  {plan === "paid" ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-600" />
                      개인 DCC {PRICE_PERSONAL_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원
                    </li>
                  ) : null}
                  {familySeats > 0 && (plan === "basic" || plan === "paid") ? (
                    <li className="flex gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
                      가족보호 {familySeats}명 ·{" "}
                      {quoteFamilyAddonKrw(familySeats).toLocaleString("ko-KR")}원
                    </li>
                  ) : null}
                  {plan === "b2b" ? (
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
                  : plan === "b2b" && adminComp
                    ? "무상 지원 적용 중"
                    : user
                      ? "월간 정기결제 계속하기"
                      : "로그인 후 결제"}
              </button>
            </div>

            <div className="space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] font-semibold leading-relaxed text-slate-600">
              <p>월간 자동갱신(정기결제)입니다. 해지 전까지 매월 동일 주기로 청구됩니다.</p>
              <p>{PERIOD_EXPIRY_BENEFIT_NOTICE_KO}</p>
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
