/**
 * SPACE HOME 청사진 v2 — 디자인 리셋 (Phase 3-2B-1D)
 * 원칙: 통창 개방 · 정돈된 동선 · 용도별 최소 가구 · 확장 슬롯 유지
 * 단위: m. 거실 바닥 중앙 ≈ 원점. 통창 = +Z.
 */

export const HOME_BLUEPRINT_ID = "space_home_apartment_v2";

export const ZONES = [
  { id: "living", labelKo: "거실" },
  { id: "bedroom", labelKo: "방 1" },
  { id: "kitchen", labelKo: "주방" },
  { id: "bath", labelKo: "욕실" }
];

export const homeBlueprint = {
  id: HOME_BLUEPRINT_ID,
  labelKo: "모던 컴팩트 아파트",
  height: 2.75,
  /** 팔레트 가이드 (씬 머티리얼과 맞춤) */
  palette: {
    wall: 0xece6dc,
    trim: 0xd4cdc2,
    wood: 0x9a7a55,
    fabric: 0x8a9098,
    accent: 0xc4b8a8
  },
  zones: {
    living: {
      id: "living",
      labelKo: "거실",
      center: [0, 1.25, 0.15],
      /**
       * 라운지 측에서 통창(+Z)·외부를 바라보며 소파·테이블 가장자리도 담는 시점.
       * 창문 앞 clearZone·천장 TV 수납으로 시야 간섭 최소화.
       */
      camera: { position: [1.55, 1.48, -0.85], target: [0.1, 1.2, 2.05] },
      bounds: { minX: -2.7, maxX: 2.7, minZ: -2.0, maxZ: 2.4 }
    },
    bedroom: {
      id: "bedroom",
      labelKo: "방 1",
      center: [-4.25, 1.2, 0.15],
      camera: { position: [-3.05, 1.55, -1.35], target: [-4.5, 0.95, 0.35] },
      bounds: { minX: -5.75, maxX: -2.95, minZ: -1.85, maxZ: 2.1 }
    },
    kitchen: {
      id: "kitchen",
      labelKo: "주방",
      center: [0.15, 1.2, -3.55],
      camera: { position: [1.45, 1.55, -2.45], target: [0.05, 1.1, -4.2] },
      bounds: { minX: -2.5, maxX: 2.5, minZ: -5.0, maxZ: -2.15 }
    },
    bath: {
      id: "bath",
      labelKo: "욕실",
      center: [-4.25, 1.15, -3.55],
      camera: { position: [-3.25, 1.5, -2.75], target: [-4.65, 1.1, -4.15] },
      bounds: { minX: -5.75, maxX: -2.95, minZ: -5.0, maxZ: -2.15 }
    }
  },
  expansionSlots: [
    {
      id: "slot_terrace_east",
      labelKo: "테라스 확장 예정",
      locked: true,
      bounds: { minX: 2.9, maxX: 5.4, minZ: -1.5, maxZ: 2.2 }
    },
    {
      id: "slot_room2_west",
      labelKo: "방 2 확장 예정",
      locked: true,
      bounds: { minX: -8.4, maxX: -5.95, minZ: -1.5, maxZ: 2.2 }
    }
  ],
  window: {
    wall: "posZ",
    /** 창문 전방 금지구역 — 가구 배치 금지 */
    clearZone: { minX: -2.5, maxX: 2.5, minZ: 1.15, maxZ: 2.45 },
    insetX: 0.12,
    insetYBottom: 0.02,
    insetYTop: 0.06
  },
  camera: {
    fov: 55,
    near: 0.05,
    far: 140,
    minDistance: 0.5,
    maxDistance: 5.5,
    minPolarAngle: 0.32,
    maxPolarAngle: Math.PI * 0.58,
    zoomSpeed: 1.45,
    rotateSpeed: 0.62,
    moveSpeed: 1.7
  },
  character: {
    spawn: [1.35, 0, 0.15],
    height: 1.68,
    style: "model_pending",
    note: "스킨드 GLB 도입 전까지 스케일 프록시만 표시"
  },
  /**
   * 최소 가구 — 창문 clearZone 침범 금지.
   * 천장 TV는 소파 위쪽(창과 반대)에 수납형으로 배치.
   */
  furniture: [
    {
      id: "liv_sofa",
      kind: "sofa",
      variantId: "sofa_linen_gray",
      zone: "living",
      position: [0, 0, -1.35],
      rotationY: 0,
      replaceable: true
    },
    {
      id: "liv_table",
      kind: "table",
      variantId: "table_marble_low",
      zone: "living",
      position: [0, 0, -0.4],
      replaceable: true
    },
    {
      id: "liv_rug",
      kind: "rug",
      variantId: "rug_amber",
      zone: "living",
      position: [0, 0.01, -0.75],
      replaceable: true
    },
    {
      id: "liv_lamp",
      kind: "floor_lamp",
      variantId: "lamp_warm_stand",
      zone: "living",
      position: [2.25, 0, -1.55],
      replaceable: true
    },
    {
      id: "liv_plant",
      kind: "plant",
      variantId: "plant_fiddle",
      zone: "living",
      position: [-2.35, 0, -1.55],
      replaceable: true
    },
    {
      id: "liv_ceiling_tv",
      kind: "ceiling_tv",
      variantId: "ceiling_tv_55",
      zone: "living",
      /** 창 시야 밖 — 소파 위 천장에 수납 */
      position: [0, 2.62, -1.05],
      replaceable: true,
      meta: { stowed: true }
    },
    {
      id: "bed_main",
      kind: "bed",
      variantId: "bed_soft_cream",
      zone: "bedroom",
      position: [-4.55, 0, 0.45],
      rotationY: Math.PI / 2,
      replaceable: true
    },
    {
      id: "bed_side",
      kind: "side_table",
      variantId: "side_walnut",
      zone: "bedroom",
      position: [-3.7, 0, 1.2],
      replaceable: true
    },
    {
      id: "bed_lamp",
      kind: "floor_lamp",
      variantId: "lamp_warm_stand",
      zone: "bedroom",
      position: [-3.7, 0, 1.55],
      replaceable: true
    },
    {
      id: "kit_counter",
      kind: "kitchen_counter",
      variantId: "kitchen_white",
      zone: "kitchen",
      position: [1.55, 0, -4.45],
      replaceable: true
    },
    {
      id: "kit_dining",
      kind: "dining_table",
      variantId: "dining_oak",
      zone: "kitchen",
      position: [-0.35, 0, -3.45],
      replaceable: true
    },
    {
      id: "kit_pendant",
      kind: "pendant",
      variantId: "pendant_dome",
      zone: "kitchen",
      position: [-0.35, 2.4, -3.45],
      replaceable: true
    },
    {
      id: "bath_vanity",
      kind: "vanity",
      variantId: "vanity_clean",
      zone: "bath",
      position: [-4.85, 0, -4.35],
      replaceable: true
    }
  ]
};

export const livingRoomBlueprint = {
  id: homeBlueprint.id,
  labelKo: homeBlueprint.zones.living.labelKo,
  size: { width: 5.4, depth: 4.4, height: homeBlueprint.height },
  camera: {
    ...homeBlueprint.camera,
    position: homeBlueprint.zones.living.camera.position,
    target: homeBlueprint.zones.living.camera.target,
    boundsPadding: 0.3
  }
};
