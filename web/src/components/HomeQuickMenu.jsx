import { useEffect, useRef, useState } from "react";
import { LETTERING_OPEN_BIZCARD_SETTINGS_EVENT } from "../lib/letteringBizcardStorage.js";
import { SHOWCASE_OPEN_SETTINGS_EVENT } from "../lib/showcase/showcaseStyleStorage.js";
import { readLocalPatch, remainingFrom } from "../lib/safetyPatch.js";
import { OPEN_SAFETY_PATCH_EVENT } from "./AnsimPatchButton.jsx";
import { handleEnterSpaceWorld } from "../lib/spaceWorldLauncher.js";

const OPEN_BIZCARD_SCANNER_EVENT = "vlue-open-bizcard-scanner";
const OPEN_SMS_INBOX_EVENT = "vlue-open-sms-inbox";

function patchIsComplete() {
  return remainingFrom(readLocalPatch()?.lastPatchedAt) > 0;
}

function IconCard() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <rect x="3" y="9" width="42" height="28" rx="8" fill="#1D4ED8" />
      <rect x="6" y="12" width="36" height="22" rx="6" fill="#3B82F6" />
      <circle cx="16" cy="21" r="4.2" fill="#fff" />
      <rect x="23" y="17.2" width="14" height="3.2" rx="1.6" fill="#fff" />
      <rect x="23" y="22.6" width="9" height="3" rx="1.5" fill="#DBEAFE" />
      <circle cx="35.5" cy="31.5" r="8" fill="#16A34A" />
      <path d="m31.8 31.6 2.3 2.3 4.6-4.8" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconScan() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <rect x="5" y="5" width="38" height="38" rx="12" fill="#0891B2" />
      <rect x="11" y="12" width="26" height="20" rx="4" fill="#fff" />
      <circle cx="19" cy="19" r="3" fill="#22D3EE" />
      <path d="M24 17.5h9M24 22h6" stroke="#0891B2" strokeWidth="2" strokeLinecap="round" />
      <path d="M14 36.5h20" stroke="#CFFAFE" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="37" cy="12" r="7" fill="#F59E0B" />
      <path d="m37 8.6 1 2.3 2.4.2-1.9 1.6.6 2.4L37 13.8l-2.1 1.3.6-2.4-1.9-1.6 2.4-.2z" fill="#fff" />
    </svg>
  );
}

function IconShowcase() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <rect x="8" y="8" width="26" height="32" rx="6" fill="#C4B5FD" />
      <rect x="12" y="5" width="26" height="34" rx="7" fill="#7C3AED" />
      <rect x="16" y="9" width="18" height="12" rx="3" fill="#DDD6FE" />
      <circle cx="21" cy="14" r="2" fill="#7C3AED" />
      <path d="m16.5 20.5 4-4 3 3 6-6 4.5 7" fill="none" stroke="#7C3AED" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="16" y="24" width="14" height="2.4" rx="1.2" fill="#EDE9FE" />
      <rect x="16" y="28.5" width="9" height="2.4" rx="1.2" fill="#C4B5FD" />
      <circle cx="34" cy="33" r="8" fill="#F43F5E" />
      <path d="M34 37.2s-4.6-2.8-4.6-5.2a2.5 2.5 0 0 1 4.6-1.3 2.5 2.5 0 0 1 4.6 1.3c0 2.4-4.6 5.2-4.6 5.2z" fill="#fff" />
    </svg>
  );
}

function IconFamily() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <path d="M24 44s14-10.2 14-20.2C38 15.2 31.7 9 24 9S10 15.2 10 23.8C10 33.8 24 44 24 44z" fill="#059669" />
      <path d="M24 40.5s11.2-8.4 11.2-16.6C35.2 16.6 30.2 12 24 12s-11.2 4.6-11.2 11.9c0 8.2 11.2 16.6 11.2 16.6z" fill="#10B981" />
      <circle cx="24" cy="22.5" r="6.2" fill="#fff" />
      <circle cx="24" cy="20.6" r="2.2" fill="#047857" />
      <path d="M20.2 25.6c.7-1.6 2-2.4 3.8-2.4s3.1.8 3.8 2.4" fill="none" stroke="#047857" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function IconSms() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <path d="M10 8h26a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H22l-8 7v-7h-4a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill="#6D28D9" />
      <path d="M12 11h24a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H22.5L16 36.2V31H12a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4z" fill="#8B5CF6" />
      <rect x="15" y="17" width="16" height="2.6" rx="1.3" fill="#fff" />
      <rect x="15" y="22.2" width="11" height="2.6" rx="1.3" fill="#EDE9FE" />
      <circle cx="36.5" cy="14" r="7" fill="#F59E0B" />
      <path d="m36.5 10.6 1 2.3 2.4.2-1.9 1.6.6 2.4-2.1-1.3-2.1 1.3.6-2.4-1.9-1.6 2.4-.2z" fill="#fff" />
    </svg>
  );
}

function IconSpaceWorld() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <rect x="4" y="6" width="40" height="36" rx="10" fill="#1E3A8A" />
      <circle cx="24" cy="24" r="11" fill="#2563EB" />
      <ellipse cx="24" cy="24" rx="5" ry="11" fill="none" stroke="#BFDBFE" strokeWidth="1.6" />
      <path d="M13 24h22M24 13c3.2 2.8 5 6.2 5 11s-1.8 8.2-5 11c-3.2-2.8-5-6.2-5-11s1.8-8.2 5-11z" fill="none" stroke="#DBEAFE" strokeWidth="1.4" />
      <path d="M15.5 19.5h17M15.5 28.5h17" stroke="#93C5FD" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="35" cy="14" r="3.2" fill="#FBBF24" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
      <path d="M24 4 8 10.5v12.2c0 8.6 6 14.6 16 18.3 10-3.7 16-9.7 16-18.3V10.5L24 4z" fill="#0F766E" />
      <path d="M24 8.2 12 13.2v9.2c0 6.6 4.6 11.4 12 14.4 7.4-3 12-7.8 12-14.4v-9.2L24 8.2z" fill="#14B8A6" />
      <path d="m17.2 23.2 4.2 4.2 9-9.2" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ITEMS = [
  {
    id: "dcc",
    label: "디지털인증명함",
    icon: IconCard,
    action: () => window.dispatchEvent(new Event(LETTERING_OPEN_BIZCARD_SETTINGS_EVENT))
  },
  {
    id: "scan",
    label: "AI명함스캔",
    icon: IconScan,
    action: () => window.dispatchEvent(new Event(OPEN_BIZCARD_SCANNER_EVENT))
  },
  {
    id: "showcase",
    label: "SNS쇼케이스",
    icon: IconShowcase,
    action: () => window.dispatchEvent(new Event(SHOWCASE_OPEN_SETTINGS_EVENT))
  },
  {
    id: "family",
    label: "가족위치",
    icon: IconFamily,
    action: () => window.dispatchEvent(new CustomEvent("vlue-open-location", { detail: { mode: "family" } }))
  },
  {
    id: "sms",
    label: "AI문자검사",
    icon: IconSms,
    action: () => window.dispatchEvent(new Event(OPEN_SMS_INBOX_EVENT))
  },
  {
    id: "patch",
    label: "안심패치",
    icon: IconShield,
    patch: true,
    action: () => window.dispatchEvent(new Event(OPEN_SAFETY_PATCH_EVENT))
  }
];

export default function HomeQuickMenu({ isDarkMode = false }) {
  const [patchComplete, setPatchComplete] = useState(() => patchIsComplete());
  const [spaceWorldToast, setSpaceWorldToast] = useState("");
  const enterLock = useRef(false);

  useEffect(() => {
    const sync = () => setPatchComplete(patchIsComplete());
    sync();
    const timer = window.setInterval(sync, 1000);
    window.addEventListener("vlue-safety-patch-changed", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("vlue-safety-patch-changed", sync);
    };
  }, []);

  useEffect(() => {
    if (!spaceWorldToast) return undefined;
    const t = window.setTimeout(() => setSpaceWorldToast(""), 3200);
    return () => window.clearTimeout(t);
  }, [spaceWorldToast]);

  const onEnterSpaceWorld = () => {
    if (enterLock.current) {
      setSpaceWorldToast("SPACE WORLD에 연결하는 중입니다…");
      return;
    }
    enterLock.current = true;
    void (async () => {
      try {
        const result = await handleEnterSpaceWorld();
        if (result?.status === "need_auth") {
          setSpaceWorldToast(result.message);
          return;
        }
        if (result?.status === "error") {
          setSpaceWorldToast(result.message || "연결에 실패했습니다.");
          return;
        }
        if (result?.status === "busy") {
          setSpaceWorldToast(result.message);
          return;
        }
        // 온보딩/진입 UI는 SpaceWorldShell 이벤트로 열림
        if (!result?.ok) {
          setSpaceWorldToast(result?.message || "SPACE WORLD를 열 수 없습니다.");
        }
      } finally {
        enterLock.current = false;
      }
    })();
  };

  return (
    <section
      className={`mx-2.5 mt-2 shrink-0 rounded-2xl border px-1 py-3 shadow-sm ${
        isDarkMode ? "border-white/10 bg-[#111827]" : "border-gray-100 bg-white"
      }`}
      aria-label="바로가기"
    >
      <div className="grid grid-cols-3 gap-x-1 gap-y-3">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.action}
              className="flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-xl px-0.5 py-1 active:scale-95"
            >
              <span className={`relative drop-shadow-[0_4px_6px_rgba(15,23,42,0.18)] ${item.id === "scan" ? "home-quick-scan" : ""}`}>
                <Icon />
                {item.id === "scan" ? <span className="home-quick-scan__line" aria-hidden /> : null}
                {item.patch ? (
                  <span className="absolute -right-1 -top-1 rounded-full bg-emerald-600 px-1.5 py-px text-[9px] font-black leading-tight text-white shadow-sm">
                    {patchComplete ? "완료" : "ON"}
                  </span>
                ) : null}
              </span>
                <span
                className={`max-w-full whitespace-normal break-keep text-center text-[11px] font-extrabold leading-tight tracking-tight sm:text-[12px] ${
                  isDarkMode ? "text-white" : "text-gray-950"
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onEnterSpaceWorld}
        className={`mx-1 mt-3 flex min-h-12 w-[calc(100%-0.5rem)] items-center gap-3 rounded-2xl border px-3 py-2 text-left active:scale-[0.99] ${
          isDarkMode ? "border-blue-300/30 bg-blue-950/45" : "border-blue-200 bg-blue-50"
        }`}
        aria-label="SPACE WORLD 진입"
      >
        <span className="drop-shadow-[0_4px_6px_rgba(15,23,42,0.18)]">
          <IconSpaceWorld />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[13px] font-extrabold leading-tight ${isDarkMode ? "text-white" : "text-gray-950"}`}>
            SPACE WORLD
          </span>
          <span className={`block text-[11px] font-bold leading-tight ${isDarkMode ? "text-blue-100" : "text-blue-800"}`}>
            새로운 탐험을, VLUE에서 경험하세요.
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-blue-700 px-2 py-1 text-[10px] font-black text-white">WORLD</span>
      </button>
      {spaceWorldToast ? (
        <p
          className={`mx-1 mt-2 rounded-xl px-3 py-2 text-center text-[11px] font-bold ${
            isDarkMode ? "bg-blue-900/70 text-blue-50" : "bg-blue-100 text-blue-900"
          }`}
          role="status"
        >
          {spaceWorldToast}
        </p>
      ) : null}
    </section>
  );
}
