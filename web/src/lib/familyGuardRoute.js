/** 비회원 가족보호 공개 링크 — https://www.vlue.kr/family-guard/{token} */

const FAMILY_GUARD_PREFIX = "/family-guard/";

export function isFamilyGuardRoute(pathname = "") {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  return p.startsWith("/family-guard/") && p.length > FAMILY_GUARD_PREFIX.length;
}

export function parseFamilyGuardTokenFromPath(pathname = "") {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  if (!p.startsWith(FAMILY_GUARD_PREFIX)) return "";
  const raw = p.slice(FAMILY_GUARD_PREFIX.length).split(/[/?#]/)[0] || "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}
