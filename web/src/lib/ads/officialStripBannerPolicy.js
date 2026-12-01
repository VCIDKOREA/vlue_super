/**
 * 공식 계정 발신/수신 띠배너 분기 (정식 출시)
 * - 발신: 수신자 화면에 공식 커스텀 배너 송출
 * - 수신 + 발신자 일반: 공식 소속 본인 화면에는 구글 띠배너
 */

/**
 * @param {{
 *   viewerIsOfficial: boolean,
 *   peerIsOfficial?: boolean,
 *   callDirection: "outbound" | "inbound" | "idle"
 * }} ctx
 * @returns {{ mode: "custom_official" | "google_strip" | "none", reason: string }}
 */
export function resolveOfficialStripBanner(ctx) {
  const viewerIsOfficial = Boolean(ctx?.viewerIsOfficial);
  const peerIsOfficial = Boolean(ctx?.peerIsOfficial);
  const callDirection = ctx?.callDirection || "idle";

  if (callDirection === "outbound" && viewerIsOfficial) {
    return { mode: "custom_official", reason: "official_outbound_to_peer" };
  }
  if (callDirection === "inbound" && viewerIsOfficial && !peerIsOfficial) {
    return { mode: "google_strip", reason: "official_inbound_from_regular" };
  }
  if (callDirection === "inbound" && !viewerIsOfficial && peerIsOfficial) {
    return { mode: "custom_official", reason: "regular_inbound_from_official" };
  }
  if (viewerIsOfficial) {
    return { mode: "google_strip", reason: "official_default_strip" };
  }
  return { mode: "google_strip", reason: "non_official_strip" };
}

/** 개인 유료·무료는 항상 구글 띠배너 (커스텀 배너 권한 없음) */
export function shouldShowGoogleStripBanner({
  isOfficialOrg = false,
  customStripBannerAllowed = false,
  hasCustomBanner = false,
  callDirection = "idle",
  peerIsOfficial = false
} = {}) {
  if (!isOfficialOrg || !customStripBannerAllowed) return true;
  const resolved = resolveOfficialStripBanner({
    viewerIsOfficial: true,
    peerIsOfficial,
    callDirection
  });
  if (resolved.mode === "custom_official" && hasCustomBanner) return false;
  return true;
}
