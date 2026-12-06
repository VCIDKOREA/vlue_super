/** 홈 「플로팅」토글 — 네이티브 퀵 버블 ON/OFF (기본 ON) */

export const QUICK_FLOATING_CHANGED_EVENT = "vlue-quick-floating-changed";

export function hasQuickFloatingBridge() {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.Android?.setQuickFloatingEnabled ||
      window.VlueLettering?.setQuickFloatingEnabled
  );
}

/** 기본 ON. 네이티브 prefs 없으면 true. */
export function readQuickFloatingEnabled() {
  if (typeof window === "undefined") return true;
  try {
    const raw =
      window.VlueLettering?.isQuickFloatingEnabled?.() ||
      window.Android?.isQuickFloatingEnabled?.() ||
      "";
    if (raw === "" || raw == null) return true;
    return String(raw) === "1" || String(raw).toLowerCase() === "true";
  } catch {
    return true;
  }
}

export function writeQuickFloatingEnabled(enabled) {
  const on = Boolean(enabled);
  try {
    window.VlueLettering?.setQuickFloatingEnabled?.(on);
  } catch {
    /* ignore */
  }
  try {
    window.Android?.setQuickFloatingEnabled?.(on ? "1" : "0");
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(
      new CustomEvent(QUICK_FLOATING_CHANGED_EVENT, { detail: { enabled: on } })
    );
  } catch {
    /* ignore */
  }
}
