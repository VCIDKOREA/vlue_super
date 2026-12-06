/** SPACE WORLD Phase 3-1 정책 상수·설정 */

export const SPACE_DEFAULT_THEME_ID = "basic_v1";

export const SPACE_DEFAULT_REGION_CODE = "korea_central_v1";

export const SPACE_CHARACTER_SCHEMA_VERSION = 1;

/** JSON 크기 상한 (문자 수, 직렬화 후) */
export const SPACE_CHARACTER_JSON_MAX_CHARS = 2048;
export const SPACE_ROOM_LAYOUT_JSON_MAX_CHARS = 4096;
export const SPACE_BGM_REF_JSON_MAX_CHARS = 512;
export const SPACE_TV_META_JSON_MAX_CHARS = 1024;
export const SPACE_SECURITY_JSON_MAX_CHARS = 4096;

/** 방문 세션 heartbeat TTL (ms) — 네트워크 단절 시 만료 */
export const SPACE_VISIT_HEARTBEAT_TTL_MS = 90_000;

/**
 * 동시접속 상한. 환경변수로만 설정 (코드에 30 고정 금지).
 * 미설정 시 테스트용 기본 30.
 */
export function getSpaceHomeDefaultVisitorCap(): number {
  const raw = String(process.env.SPACE_HOME_DEFAULT_VISITOR_CAP || "").trim();
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 1 && n <= 500) return Math.floor(n);
  return 30;
}

export function resolveHomeVisitorCap(homeCap: number | null | undefined): number {
  if (typeof homeCap === "number" && Number.isFinite(homeCap) && homeCap >= 1) {
    return Math.min(500, Math.floor(homeCap));
  }
  return getSpaceHomeDefaultVisitorCap();
}

export const DEFAULT_HOME_INTERIOR: Array<{
  itemKey: string;
  labelKo: string;
  category: string;
  sortOrder: number;
  transformJson: Record<string, number>;
}> = [
  {
    itemKey: "floor_basic",
    labelKo: "기본 바닥",
    category: "structure",
    sortOrder: 0,
    transformJson: { x: 0, y: 0, z: 0 }
  },
  {
    itemKey: "wall_basic",
    labelKo: "기본 벽",
    category: "structure",
    sortOrder: 1,
    transformJson: { x: 0, y: 0, z: 0 }
  },
  {
    itemKey: "ceiling_tv_placeholder",
    labelKo: "천장 TV",
    category: "appliance",
    sortOrder: 2,
    transformJson: { x: 0, y: 2.4, z: 0 }
  },
  {
    itemKey: "sofa_basic",
    labelKo: "기본 소파",
    category: "furniture",
    sortOrder: 3,
    transformJson: { x: 0, y: 0, z: -1.2 }
  }
];
