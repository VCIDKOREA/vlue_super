import { createPortal } from "react-dom";
import { EXTERNAL_NAV_APPS, launchExternalNavApp } from "../../lib/externalNavApps.js";

/**
 * 가족 프로필 탭 → 외부 내비/지도 5종 선택
 */
export default function FamilyExternalNavSheet({
  open,
  member,
  dark = false,
  onClose,
  onNotice
}) {
  if (!open || !member || typeof document === "undefined") return null;

  const lat = Number(member.lat);
  const lng = Number(member.lng);
  const name = String(member.displayName || member.name || "가족").trim() || "가족";
  const address = String(member.addressLabel || member.address || "").trim();
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);

  const glass = dark
    ? "border border-white/10 bg-[#0c1220] text-white"
    : "border border-black/5 bg-white text-slate-900";

  const onPick = (appId) => {
    if (!hasCoords) {
      onNotice?.("상대 위치를 아직 받지 못했습니다.");
      return;
    }
    const result = launchExternalNavApp({
      id: appId,
      lat,
      lng,
      name,
      address
    });
    if (!result.ok) {
      onNotice?.(result.error || "앱을 열지 못했습니다.");
      return;
    }
    onClose?.();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[720] flex items-end justify-center bg-black/45"
      onClick={() => onClose?.()}
      role="presentation"
    >
      <div
        className={`w-full max-w-lg rounded-t-[28px] px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 shadow-2xl ${glass}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="외부 길안내 앱 선택"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-current opacity-20" />
        <div className="mb-3 px-1">
          <p className="text-[16px] font-black tracking-tight">{name}</p>
          {address ? (
            <p className={`mt-0.5 text-[12px] font-medium ${dark ? "text-white/60" : "text-slate-500"}`}>
              {address}
            </p>
          ) : null}
          {hasCoords ? (
            <p className={`mt-1 text-[11px] font-semibold ${dark ? "text-white/45" : "text-slate-400"}`}>
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </p>
          ) : (
            <p className="mt-1 text-[12px] font-semibold text-amber-500">위치를 아직 받지 못했습니다</p>
          )}
          <p className={`mt-2 text-[12px] font-medium ${dark ? "text-white/70" : "text-slate-600"}`}>
            길안내 앱을 선택하면 목적지가 자동 입력됩니다
          </p>
        </div>
        <ul className="space-y-1.5">
          {EXTERNAL_NAV_APPS.map((app) => (
            <li key={app.id}>
              <button
                type="button"
                disabled={!hasCoords}
                className={`flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[15px] font-bold transition active:scale-[0.99] disabled:opacity-40 ${
                  dark ? "bg-white/10 hover:bg-white/15" : "bg-slate-50 hover:bg-slate-100"
                }`}
                onClick={() => onPick(app.id)}
              >
                <span>{app.label}</span>
                <span className="text-[18px] opacity-40">›</span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className={`mt-3 w-full py-3 text-[13px] font-semibold ${dark ? "text-white/50" : "text-slate-400"}`}
          onClick={() => onClose?.()}
        >
          닫기
        </button>
      </div>
    </div>,
    document.body
  );
}
