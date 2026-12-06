/**
 * SPACE HOME Living Lab — 독립 프로토타입 경로.
 * 기존 VLUE 해시 라우트·앱 셸과 분리.
 */
export const SPACE_HOME_LIVING_LAB_PATH = "/space-home-lab";

export function isSpaceHomeLivingLabRoute(pathname = "") {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  return p === SPACE_HOME_LIVING_LAB_PATH;
}
