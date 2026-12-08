import { useEffect, useMemo, useState } from "react";
import { ShieldCheck, Bell } from "lucide-react";
import { apiUrl } from "../../lib/apiBase.js";
import { parseFamilyGuardTokenFromPath } from "../../lib/familyGuardRoute.js";
import { isFcmWebPushConfigured } from "../../lib/fcmWebPush.js";

/**
 * 비회원 가족보호 전용 안전 웹 — 웹 푸시 수신 허용
 * URL: /family-guard/{token}
 */
export default function FamilyGuardPage() {
  const token = useMemo(
    () => parseFamilyGuardTokenFromPath(typeof window !== "undefined" ? window.location.pathname : ""),
    []
  );
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pushOk, setPushOk] = useState(false);

  useEffect(() => {
    if (!token) {
      setError("유효하지 않은 보호 링크입니다.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(apiUrl(`/api/family-protection/guard/${encodeURIComponent(token)}`));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "초대를 찾을 수 없습니다.");
        if (!cancelled) {
          setInvite(data.invite || data);
          if (data.invite?.webPushReady || data.webPushReady) setPushOk(true);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "불러오기 실패");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const enableWebPush = async () => {
    setBusy(true);
    setError("");
    try {
      if (!isFcmWebPushConfigured()) {
        throw new Error("웹 푸시 설정이 없습니다. 브라우저 알림을 허용할 수 없습니다.");
      }
      if (!("Notification" in window) || !("serviceWorker" in navigator)) {
        throw new Error("이 브라우저는 웹 푸시를 지원하지 않습니다.");
      }
      let permission = Notification.permission;
      if (permission === "default") permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("알림 권한이 필요합니다.");

      const { initializeApp, getApps } = await import("firebase/app");
      const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
      const supported = await isSupported();
      if (!supported) throw new Error("이 환경에서는 메시징을 사용할 수 없습니다.");

      const apiKey = String(import.meta.env.VITE_FIREBASE_API_KEY ?? "").trim();
      const projectId = String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "").trim();
      const messagingSenderId = String(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "").trim();
      const appId = String(import.meta.env.VITE_FIREBASE_APP_ID ?? "").trim();
      const vapidKey = String(import.meta.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY ?? "").trim();
      const authDomain =
        String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? "").trim() ||
        `${projectId}.firebaseapp.com`;

      const app =
        getApps().length > 0
          ? getApps()[0]
          : initializeApp({ apiKey, authDomain, projectId, messagingSenderId, appId });
      const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
      await navigator.serviceWorker.ready;
      const messaging = getMessaging(app);
      const fcmToken = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: registration
      });
      if (!fcmToken) throw new Error("푸시 토큰을 받지 못했습니다.");

      const res = await fetch(
        apiUrl(`/api/family-protection/guard/${encodeURIComponent(token)}/web-push`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: fcmToken,
            keys: { fcmToken, provider: "fcm_web" }
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "웹 푸시 등록 실패");
      setPushOk(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "웹 푸시 등록 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-violet-50/40 to-white px-4 py-10">
      <div className="mx-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600 text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-violet-600">VLUE 가족보호</p>
            <h1 className="text-xl font-black text-slate-900">보호 알림 수신</h1>
          </div>
        </div>

        {error ? (
          <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-700">
            {error}
          </p>
        ) : null}

        {invite ? (
          <div className="mt-5 space-y-3">
            <p className="text-[14px] leading-relaxed text-slate-700" style={{ wordBreak: "keep-all" }}>
              <strong>{invite.inviteeName || "가족"}</strong>님,
              보호자로부터 가족보호 초대가 도착했습니다. 브라우저 알림(웹 푸시)을 허용하면 위급 상황(SOS) 시
              무료로 즉시 알림을 받습니다. 별도 앱 설치나 유료 알림톡이 필요하지 않습니다.
            </p>
            {invite.expiresAt ? (
              <p className="text-[12px] text-slate-500">
                링크 유효기한: {String(invite.expiresAt).slice(0, 10)}
              </p>
            ) : null}

            {pushOk ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-semibold text-emerald-800">
                웹 푸시 수신이 활성화되었습니다. 위급 알림이 이 브라우저로 전송됩니다.
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void enableWebPush()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 py-3 text-[14px] font-extrabold text-white disabled:opacity-60"
              >
                <Bell className="h-4 w-4" />
                {busy ? "등록 중…" : "웹 푸시 알림 허용하기"}
              </button>
            )}

            <a
              href="https://www.vlue.kr/download"
              className="block text-center text-[12px] font-bold text-violet-700 underline-offset-2 hover:underline"
            >
              VLUE 앱 설치하고 회원으로 연동하기
            </a>
          </div>
        ) : !error ? (
          <p className="mt-6 text-center text-[13px] text-slate-500">초대 정보를 불러오는 중…</p>
        ) : null}
      </div>
    </div>
  );
}
