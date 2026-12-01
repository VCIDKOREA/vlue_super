import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildPaymentPreview,
  REFERRAL_HELP_TOOLTIP_KO,
  PERIOD_EXPIRY_BENEFIT_NOTICE_KO
} from "../lib/membershipBm.js";
import { verifyReferralCode } from "../lib/referralVerifyApi.js";

const IDLE = { status: "idle", message: "", sponsorDisplayName: "", sponsorHandle: "", referralCode: "" };

/**
 * 추천인 입력 — 전화번호 또는 VLUE 코드(선택). 요금 할인 없음. 관계만 저장.
 */
export default function ReferralCodeVerifyBlock({
  billingCycle = "monthly",
  referralCode,
  onReferralCodeChange,
  onMetaChange,
  isDarkMode = false,
  requireReferrer = false,
  hidePaymentPreview = false,
  withDccAddon = false,
  officialOrg = false
}) {
  const [check, setCheck] = useState(IDLE);
  const [busy, setBusy] = useState(false);
  const [noReferrer, setNoReferrer] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const codeTrim = String(referralCode || "").trim();
  const hasCode = Boolean(codeTrim) && !noReferrer;
  const verified = check.status === "ok" && !noReferrer;

  const paymentPreview = useMemo(
    () => buildPaymentPreview(billingCycle, false, { withDccAddon, officialOrg }),
    [billingCycle, withDccAddon, officialOrg]
  );

  useEffect(() => {
    onMetaChange?.({
      hasCode,
      noReferrer,
      verified: noReferrer || verified,
      discountAgree: true,
      codeForApi: verified ? check.referralCode || codeTrim : null,
      sponsorDisplayName: verified ? check.sponsorDisplayName : "",
      sponsorHandle: verified ? check.sponsorHandle : ""
    });
  }, [hasCode, noReferrer, verified, check, codeTrim, onMetaChange]);

  const resetCheck = useCallback(() => {
    setCheck(IDLE);
  }, []);

  const onCodeChange = (v) => {
    onReferralCodeChange?.(v);
    setNoReferrer(false);
    resetCheck();
  };

  const selectNoReferrer = () => {
    if (requireReferrer) return;
    if (noReferrer) {
      cancelNoReferrer();
      return;
    }
    onReferralCodeChange?.("");
    setNoReferrer(true);
    resetCheck();
    setCheck({
      ...IDLE,
      status: "ok",
      message: "추천인 없이 진행합니다."
    });
  };

  const cancelNoReferrer = () => {
    setNoReferrer(false);
    resetCheck();
  };

  const runVerify = async () => {
    if (!codeTrim) {
      setCheck({ ...IDLE, status: "invalid", message: "전화번호 또는 VLUE 코드를 입력해 주세요." });
      return;
    }
    setBusy(true);
    setCheck({ ...IDLE, status: "checking", message: "추천인 확인 중…" });
    try {
      const data = await verifyReferralCode(codeTrim);
      if (!data.valid) {
        setCheck({
          ...IDLE,
          status: "invalid",
          message: data.error || "유효하지 않은 추천인입니다."
        });
        return;
      }
      setCheck({
        status: "ok",
        message: "추천인이 확인되었습니다.",
        sponsorDisplayName: data.sponsorDisplayName || "",
        sponsorHandle: data.sponsorHandle || "",
        referralCode: data.referralCode || codeTrim
      });
    } catch (e) {
      setCheck({
        ...IDLE,
        status: "invalid",
        message: e instanceof Error ? e.message : "확인 요청에 실패했습니다."
      });
    } finally {
      setBusy(false);
    }
  };

  const textStrong = isDarkMode ? "text-gray-100" : "text-slate-900";
  const textSub = isDarkMode ? "text-gray-400" : "text-slate-600";
  const fieldBorder = isDarkMode ? "border-white/15 bg-white/5" : "border-slate-200 bg-white";

  return (
    <div className="space-y-3">
      <label className={`block text-[12px] font-bold ${textStrong}`}>
        <span className="inline-flex items-center gap-1.5">
          추천인 (전화번호 또는 VLUE 코드 · 선택)
          <button
            type="button"
            aria-label="추천인 도움말"
            onClick={() => setHelpOpen((v) => !v)}
            className={`inline-flex h-4 w-4 items-center justify-center rounded-full border text-[10px] font-black ${
              isDarkMode ? "border-white/30 text-gray-200" : "border-slate-300 text-slate-600"
            }`}
          >
            ?
          </button>
        </span>
        {helpOpen ? (
          <p
            className={`mt-1.5 rounded-lg border px-2.5 py-2 text-[10px] font-semibold leading-relaxed ${
              isDarkMode
                ? "border-amber-400/30 bg-amber-950/40 text-amber-100"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {REFERRAL_HELP_TOOLTIP_KO}
          </p>
        ) : null}
        <div className="mt-1.5 space-y-1.5">
          <input
            value={noReferrer ? "" : referralCode}
            onChange={(e) => {
              const v = e.target.value;
              const digits = v.replace(/\D/g, "");
              onCodeChange(digits.length >= 10 ? digits : v.toUpperCase());
            }}
            placeholder={requireReferrer ? "전화번호 또는 VLUE 코드" : "01012345678 또는 VLUE 코드"}
            disabled={noReferrer}
            className={`w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none focus:border-blue-400 disabled:opacity-60 ${fieldBorder}`}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy || !codeTrim || noReferrer}
              onClick={runVerify}
              className="rounded-full bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-45"
            >
              {busy ? "확인 중" : "추천인 확인"}
            </button>
            {!requireReferrer ? (
              <button
                type="button"
                disabled={busy}
                onClick={selectNoReferrer}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold disabled:opacity-45 ${
                  noReferrer
                    ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                    : isDarkMode
                      ? "border-white/20 bg-white/5 text-gray-300"
                      : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {noReferrer ? "선택 해제" : "추천인 없음"}
              </button>
            ) : null}
          </div>
        </div>
      </label>

      {check.status === "checking" && (
        <p className={`text-[11px] font-semibold ${textSub}`}>{check.message}</p>
      )}
      {check.status === "invalid" && check.message && (
        <p className="rounded-lg bg-red-50 px-2 py-2 text-[11px] font-semibold text-red-800">{check.message}</p>
      )}
      {verified && noReferrer && (
        <div
          className={`rounded-lg border px-3 py-2.5 ${
            isDarkMode ? "border-slate-400/30 bg-slate-800/40" : "border-slate-200 bg-slate-50"
          }`}
        >
          <p className={`text-[11px] font-black ${textStrong}`}>✓ 추천인 없이 진행</p>
          <p className={`mt-1 text-[10px] leading-relaxed ${textSub}`}>
            추천 관계는 저장되지 않습니다. 요금에는 영향이 없습니다.
          </p>
        </div>
      )}
      {verified && !noReferrer && (
        <div
          className={`rounded-lg border px-3 py-2.5 ${
            isDarkMode ? "border-emerald-400/30 bg-emerald-900/20" : "border-emerald-200 bg-emerald-50"
          }`}
        >
          <p className={`text-[11px] font-black ${isDarkMode ? "text-emerald-200" : "text-emerald-900"}`}>
            ✓ 추천인 확인 완료
          </p>
          <p className={`mt-1 text-[12px] font-bold ${textStrong}`}>{check.sponsorDisplayName}</p>
          {check.sponsorHandle ? (
            <p className={`text-[11px] ${textSub}`}>회원 ID {check.sponsorHandle}</p>
          ) : null}
          <p className={`mt-1 text-[10px] leading-relaxed ${textSub}`}>{REFERRAL_HELP_TOOLTIP_KO}</p>
        </div>
      )}

      {!hidePaymentPreview ? (
        <div
          className={`rounded-xl border px-3 py-2.5 ${
            isDarkMode ? "border-blue-400/25 bg-blue-950/30" : "border-blue-100 bg-blue-50/80"
          }`}
        >
          <p className={`text-[11px] font-bold ${isDarkMode ? "text-blue-200/90" : "text-blue-900/80"}`}>
            예상 결제 (1개월)
          </p>
          <p
            className={`mt-0.5 text-[17px] font-black tabular-nums leading-tight ${
              isDarkMode ? "text-blue-100" : "text-blue-900"
            }`}
          >
            {paymentPreview.amountLabel}
          </p>
          <p className={`mt-0.5 text-[10px] leading-snug ${isDarkMode ? "text-blue-200/70" : "text-blue-800/75"}`}>
            {PERIOD_EXPIRY_BENEFIT_NOTICE_KO}
          </p>
          {paymentPreview.badges.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {paymentPreview.badges.map((b) => (
                <span
                  key={b}
                  className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                    isDarkMode ? "bg-blue-500/25 text-blue-100" : "bg-blue-100 text-blue-800"
                  }`}
                >
                  {b}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 부모에서 다음 단계 전 검증용 — 할인 동의 불필요 */
export function validateReferralMeta(meta) {
  if (meta?.noReferrer) return { ok: true, verifiedCode: null };
  if (!meta?.hasCode) {
    return {
      ok: false,
      message: "추천인을 입력·확인하거나 「추천인 없음」을 선택해 주세요."
    };
  }
  if (!meta.verified) {
    return { ok: false, message: "추천인을 입력한 뒤 「추천인 확인」을 완료해 주세요." };
  }
  return { ok: true, verifiedCode: meta.codeForApi };
}

export function validateReferralMetaB2b(meta) {
  if (meta?.noReferrer) return { ok: true, verifiedCode: null };
  if (!meta?.hasCode) return { ok: true, verifiedCode: null };
  if (!meta?.verified) {
    return {
      ok: false,
      message: "추천인을 입력한 뒤 「추천인 확인」을 완료하거나 「추천인 없음」을 선택해 주세요."
    };
  }
  return { ok: true, verifiedCode: meta.codeForApi || null };
}
