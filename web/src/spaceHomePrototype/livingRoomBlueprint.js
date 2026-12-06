/**
 * SPACE HOME 거실 청사진 (데이터 전용).
 * 렌더러와 분리 — 향후 API 테마/레이아웃 연동 시 이 구조만 교체.
 * 단위: 미터. 원점 = 바닥 중앙.
 */

export const LIVING_ROOM_BLUEPRINT_ID = "living_room_basic_v1";

export const livingRoomBlueprint = {
  id: LIVING_ROOM_BLUEPRINT_ID,
  labelKo: "기본 거실",
  /** 내부 공간 크기 */
  size: {
    width: 6.4,
    depth: 5.0,
    height: 2.72
  },
  /** +Z 벽 = 대형 통창 */
  windowWall: "posZ",
  window: {
    /** 통창 여백(프레임) — 최소화 */
    insetX: 0.12,
    insetYBottom: 0.04,
    insetYTop: 0.08,
    glassThickness: 0.02
  },
  camera: {
    /** 최초 시점 — 소파 쪽에서 통창을 바라봄 */
    position: [0.2, 1.48, -1.85],
    target: [0, 1.25, 2.2],
    fov: 60,
    near: 0.05,
    far: 120,
    minDistance: 0.55,
    maxDistance: 3.4,
    minPolarAngle: 0.35,
    maxPolarAngle: Math.PI * 0.58,
    /** 방 안 궤도 제한 (타깃 기준 대략) */
    boundsPadding: 0.35
  },
  furniture: {
    sofa: { position: [0, 0, -1.55], rotationY: 0, width: 2.4, depth: 0.9, height: 0.78 },
    table: { position: [0, 0, -0.35], width: 1.15, depth: 0.55, height: 0.38 },
    tv: {
      /** 벽걸이 — 통창 반대편(-Z). 방송용 천장 TV와 무관한 일반 소품 */
      position: [0, 1.25, -2.42],
      width: 1.55,
      height: 0.88,
      depth: 0.06
    },
    floorLamp: { position: [-2.55, 0, -1.7], height: 1.65 },
    pendant: { position: [0, 2.35, -0.35] }
  },
  materials: {
    floor: { color: 0xb8956a, roughness: 0.72, metalness: 0.05 },
    wall: { color: 0xe8e2d8, roughness: 0.9, metalness: 0.0 },
    ceiling: { color: 0xf3efe8, roughness: 0.95, metalness: 0.0 },
    trim: { color: 0xd5cfc4, roughness: 0.65, metalness: 0.05 },
    sofa: { color: 0x5c6570, roughness: 0.82, metalness: 0.02 },
    wood: { color: 0x8a6a48, roughness: 0.55, metalness: 0.08 },
    tvBezel: { color: 0x1a1c1f, roughness: 0.4, metalness: 0.35 },
    tvScreen: { color: 0x0b1018, roughness: 0.25, metalness: 0.6, emissive: 0x142030, emissiveIntensity: 0.25 }
  }
};
