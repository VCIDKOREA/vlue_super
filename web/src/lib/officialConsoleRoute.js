/**
 * 공식계정 전용 콘솔 진입 경로 — 일반 마케팅 홈(헤더/푸터)과 완전 분리.
 */
export const OFFICIAL_CONSOLE_PC_PATH = "/official-console";
export const OFFICIAL_CONSOLE_MOBILE_PATH = "/m/official-console";

const LEGACY_PATHS = new Set([
  "/official/admin",
  "/m/official/admin",
  "/official/console",
  "/m/official/console"
]);

function normalizePath(pathname = "") {
  return String(pathname || "").replace(/\/+$/, "") || "/";
}

export function isOfficialConsolePath(pathname = "") {
  const p = normalizePath(pathname);
  return p === OFFICIAL_CONSOLE_PC_PATH || p === OFFICIAL_CONSOLE_MOBILE_PATH;
}

export function isLegacyOfficialAdminPath(pathname = "") {
  return LEGACY_PATHS.has(normalizePath(pathname));
}

/** 현재 호스트 기준 전용 콘솔 URL */
export function resolveOfficialConsoleUrl(surface) {
  const isMobile =
    surface === "mobile_web" ||
    (typeof window !== "undefined" &&
      (normalizePath(window.location.pathname).startsWith("/m/") ||
        (window.matchMedia && window.matchMedia("(max-width: 768px)").matches)));
  try {
    const host =
      typeof window !== "undefined" ? String(window.location.hostname || "").toLowerCase() : "";
    const path =
      typeof window !== "undefined" ? normalizePath(window.location.pathname) : "/";
    const inAppShell =
      path === "/app" ||
      path.startsWith("/app/") ||
      (typeof navigator !== "undefined" &&
        /VLUE-(Android|iOS|PC)-App/i.test(String(navigator.userAgent || "")));
    const useProdMarketing =
      inAppShell ||
      (!host.includes("localhost") &&
        host !== "127.0.0.1" &&
        host !== "www.vlue.kr" &&
        host !== "m.vlue.kr" &&
        host !== "vlue.kr");

    if (useProdMarketing) {
      return isMobile
        ? `https://m.vlue.kr${OFFICIAL_CONSOLE_MOBILE_PATH}`
        : `https://www.vlue.kr${OFFICIAL_CONSOLE_PC_PATH}`;
    }
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://www.vlue.kr";
    return `${origin}${isMobile ? OFFICIAL_CONSOLE_MOBILE_PATH : OFFICIAL_CONSOLE_PC_PATH}`;
  } catch {
    return isMobile
      ? `https://m.vlue.kr${OFFICIAL_CONSOLE_MOBILE_PATH}`
      : `https://www.vlue.kr${OFFICIAL_CONSOLE_PC_PATH}`;
  }
}

/**
 * 레거시 /official/admin · #official-admin → 전용 콘솔로 즉시 이동.
 * @returns {boolean} 리다이렉트 수행 여부
 */
export function redirectLegacyOfficialAdminToConsole() {
  if (typeof window === "undefined") return false;
  const path = normalizePath(window.location.pathname);
  const hash = String(window.location.hash || "").replace(/^#/, "").split("?")[0];
  const search = window.location.search || "";

  if (isOfficialConsolePath(path)) return false;

  if (isLegacyOfficialAdminPath(path) || hash === "official-admin" || hash === "official_admin") {
    const mobile = path.startsWith("/m/") || path === "/m";
    const target = `${mobile ? OFFICIAL_CONSOLE_MOBILE_PATH : OFFICIAL_CONSOLE_PC_PATH}${search}`;
    window.location.replace(target);
    return true;
  }
  return false;
}

export function isOfficialConsoleEntry() {
  if (typeof window === "undefined") return false;
  return isOfficialConsolePath(window.location.pathname);
}
