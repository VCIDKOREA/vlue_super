import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { apiUrl } from "../../lib/apiBase.js";
import { vlueAuthHeaders } from "../../lib/vlueAuthHeaders.js";
import {
  MAX_FAMILY_MEMBERS,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW
} from "../../lib/membershipBm.js";
import { requestPortoneV2Payment, defaultPortoneV2RedirectUrl } from "../../lib/portoneV2Payment.js";
import { getPortoneV2ChannelKey, getPortoneV2StoreId } from "../../lib/portoneV2Env.js";

const FAMILY_SEAT_PENDING_KEY = "vlue_v2_pay_family_seats";

/**
 * 가족보호 옵션 [- 1 +] 슬롯 UI + 잔여일 분기 팝업 + 회원/비회원 분기 결과
 */
export default function FamilySeatPurchasePanel({ onComplete }) {
  const [seatCount, setSeatCount] = useState(1);
  const [slots, setSlots] = useState([{ name: "", phone: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [inviteResults, setInviteResults] = useState(null);

  const monthlyAddon = useMemo(
    () => seatCount * PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
    [seatCount]
  );

  const setCount = (next) => {
    const n = Math.max(1, Math.min(MAX_FAMILY_MEMBERS, next));
    setSeatCount(n);
    setSlots((prev) => {
      const copy = prev.slice(0, n);
      while (copy.length < n) copy.push({ name: "", phone: "" });
      return copy;
    });
    setPreview(null);
    setInviteResults(null);
  };

  const updateSlot = (idx, key, value) => {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, [key]: value } : s)));
  };

  const runPreview = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/family-protection/seats/preview"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
        body: JSON.stringify({ seatCount })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "미리보기 실패");
      setPreview(data.preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "미리보기 실패");
    } finally {
      setBusy(false);
    }
  };

  const postActivate = async (paymentId) => {
    const res = await fetch(apiUrl("/api/family-protection/seats/activate"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({
        seatCount,
        paymentId: paymentId || undefined,
        drafts: slots.map((s) => ({ name: s.name, phone: s.phone }))
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || "슬롯 활성화 실패");
    return data;
  };

  const activateNow = async () => {
    setBusy(true);
    setError("");
    try {
      const amountKrw = seatCount * PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW;
      const orderName = `VLUE 가족보호 옵션 ${seatCount}명 (${amountKrw.toLocaleString("ko-KR")}원)`;
      const pending = {
        kind: "family_addon",
        seatCount,
        drafts: slots.map((s) => ({ name: s.name, phone: s.phone })),
        amount: amountKrw,
        orderName
      };
      try {
        sessionStorage.setItem(FAMILY_SEAT_PENDING_KEY, JSON.stringify(pending));
        sessionStorage.setItem("vlue_v2_pay_amount", String(amountKrw));
        sessionStorage.setItem("vlue_v2_pay_order_name", orderName);
      } catch {
        /* ignore */
      }

      if (!getPortoneV2StoreId() || !getPortoneV2ChannelKey()) {
        throw new Error("결제 설정(Store/Channel)이 없습니다.");
      }

      const payResult = await requestPortoneV2Payment({
        orderName,
        goods_name: orderName,
        totalAmount: amountKrw,
        payMethod: "CARD",
        redirectUrl: defaultPortoneV2RedirectUrl(),
        customData: {
          source: "family_seat_addon",
          productKind: "family_addon",
          seatCount,
          amountKrw
        }
      });

      if (payResult?.redirected) {
        setPreview(null);
        return;
      }

      const paymentId = String(payResult?.paymentId || payResult?.complete?.paymentId || "");
      const data = await postActivate(paymentId);
      try {
        sessionStorage.removeItem(FAMILY_SEAT_PENDING_KEY);
      } catch {
        /* ignore */
      }
      setInviteResults(data.invites || []);
      setPreview(null);
      onComplete?.(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "결제·활성화 실패");
    } finally {
      setBusy(false);
    }
  };

  const scheduleNext = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/family-protection/seats/schedule"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
        body: JSON.stringify({ seatCount })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "예약 실패");
      setPreview(null);
      onComplete?.(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "예약 실패");
    } finally {
      setBusy(false);
    }
  };

  const shareKakao = (url, name) => {
    try {
      if (window.Kakao?.Share?.sendDefault) {
        window.Kakao.Share.sendDefault({
          objectType: "text",
          text: `${name || "가족"}님, VLUÉ 가족보호 초대 링크입니다.\n${url}`,
          link: { mobileWebUrl: url, webUrl: url }
        });
        return;
      }
    } catch {
      /* fall through */
    }
    try {
      void navigator.clipboard?.writeText(url);
      window.alert("보호 링크가 복사되었습니다. 카카오톡으로 전달해 주세요.");
    } catch {
      window.prompt("아래 링크를 복사해 카카오톡으로 보내 주세요.", url);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h3 className="text-sm font-black text-slate-900">가족보호 옵션 · 인원 추가</h3>
      <p className="mt-1 text-[12px] text-slate-600" style={{ wordBreak: "keep-all" }}>
        개인 DCC({PRICE_PERSONAL_DCC_MONTHLY_KRW.toLocaleString("ko-KR")}원) 구독자만 추가 가능.
        대상자 1인당 월 {PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원 · 최대{" "}
        {MAX_FAMILY_MEMBERS}명. 일할 계산 없음.
      </p>

      <div className="mt-4 flex items-center justify-center gap-4">
        <button
          type="button"
          aria-label="인원 감소"
          disabled={seatCount <= 1 || busy}
          onClick={() => setCount(seatCount - 1)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <div className="min-w-[4.5rem] text-center">
          <p className="text-2xl font-black text-slate-900">{seatCount}</p>
          <p className="text-[11px] font-bold text-violet-700">
            +{monthlyAddon.toLocaleString("ko-KR")}원/월
          </p>
        </div>
        <button
          type="button"
          aria-label="인원 증가"
          disabled={seatCount >= MAX_FAMILY_MEMBERS || busy}
          onClick={() => setCount(seatCount + 1)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {slots.map((slot, idx) => (
          <div key={idx} className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-2">
            <label className="block text-[11px] font-bold text-slate-600">
              이름
              <input
                value={slot.name}
                onChange={(e) => updateSlot(idx, "name", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                placeholder={`${idx + 1}번째 가족 이름`}
              />
            </label>
            <label className="block text-[11px] font-bold text-slate-600">
              휴대폰 번호
              <input
                value={slot.phone}
                onChange={(e) => updateSlot(idx, "phone", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                placeholder="01012345678"
                inputMode="tel"
              />
            </label>
          </div>
        ))}
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700">{error}</p>
      ) : null}

      <button
        type="button"
        disabled={busy}
        onClick={() => void runPreview()}
        className="mt-4 w-full rounded-xl bg-violet-600 py-3 text-[14px] font-extrabold text-white disabled:opacity-60"
      >
        {busy ? "확인 중…" : "추가·결제 안내 확인"}
      </button>

      {preview ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <p className="text-[11px] font-bold uppercase tracking-wide text-violet-600">가족보호 결제 안내</p>
            <p className="mt-2 text-[14px] leading-relaxed text-slate-800" style={{ wordBreak: "keep-all" }}>
              {preview.messageKo}
            </p>
            <p className="mt-2 text-[12px] text-slate-500">
              즉시 결제 {Number(preview.immediateChargeKrw || 0).toLocaleString("ko-KR")}원 · 다음 합산{" "}
              {Number(preview.nextCombinedKrw || 0).toLocaleString("ko-KR")}원
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {preview.mode === "near_renewal_choice" ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void scheduleNext()}
                    className="rounded-xl bg-slate-900 py-2.5 text-[13px] font-bold text-white"
                  >
                    다음 결제일에 자동 추가(예약)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void activateNow()}
                    className="rounded-xl bg-violet-600 py-2.5 text-[13px] font-bold text-white"
                  >
                    지금 바로 이용({PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원 결제)
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void activateNow()}
                  className="rounded-xl bg-violet-600 py-2.5 text-[13px] font-bold text-white"
                >
                  동의 및 결제
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-[13px] font-bold text-slate-600"
              >
                취소
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {Array.isArray(inviteResults) && inviteResults.length ? (
        <div className="mt-4 space-y-2 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
          <p className="text-[12px] font-bold text-emerald-900">등록·초대 결과</p>
          {inviteResults.map((inv, i) => (
            <div key={i} className="rounded-lg bg-white px-3 py-2 text-[12px] text-slate-700">
              <strong>{inv.name || "가족"}</strong> · {inv.phone}
              {inv.isVlueMember ? (
                <p className="mt-0.5 text-emerald-700">VLUÉ 회원 — 앱 푸시·인앱 알림으로 초대 전송</p>
              ) : (
                <div className="mt-1">
                  <p className="text-amber-800">비회원 — 보호 웹 링크를 카카오톡으로 전달해 주세요.</p>
                  {inv.familyGuardUrl ? (
                    <button
                      type="button"
                      onClick={() => shareKakao(inv.familyGuardUrl, inv.name)}
                      className="mt-1 rounded-lg bg-[#FEE500] px-3 py-1.5 text-[12px] font-bold text-slate-900"
                    >
                      카카오톡으로 보호 링크 보내기
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
