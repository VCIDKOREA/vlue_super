/**
 * 교체 가능 가구 카탈로그 (로컬).
 * kind + variantId 로 교체. 구조물(벽/바닥)과 분리.
 */

export const FURNITURE_KINDS = {
  sofa: "sofa",
  table: "table",
  bed: "bed",
  side_table: "side_table",
  floor_lamp: "floor_lamp",
  pendant: "pendant",
  dining_table: "dining_table",
  kitchen_counter: "kitchen_counter",
  cabinet: "cabinet",
  rug: "rug",
  plant: "plant",
  ceiling_tv: "ceiling_tv",
  vanity: "vanity"
};

/** 기본 variant 정의 */
export const FURNITURE_VARIANTS = {
  sofa_linen_gray: { kind: "sofa", labelKo: "리넨 그레이 소파", color: 0x8a9098 },
  sofa_velvet_navy: { kind: "sofa", labelKo: "소프트 차콜 소파", color: 0x5c6370 },
  table_oak_round: { kind: "table", labelKo: "오크 라운드 테이블", color: 0x9a7a55 },
  table_marble_low: { kind: "table", labelKo: "마블 로우 테이블", color: 0xe4dfd6 },
  bed_soft_cream: { kind: "bed", labelKo: "크림 침대", color: 0xeae4da },
  bed_charcoal: { kind: "bed", labelKo: "웜 그레이 침대", color: 0x6a6f78 },
  side_walnut: { kind: "side_table", labelKo: "월넛 사이드", color: 0x8a6a4a },
  lamp_warm_stand: { kind: "floor_lamp", labelKo: "웜 스탠드", color: 0xefe6d8 },
  pendant_dome: { kind: "pendant", labelKo: "돔 펜던트", color: 0xf3ebe0 },
  dining_oak: { kind: "dining_table", labelKo: "오크 식탁", color: 0x9a7a55 },
  kitchen_white: { kind: "kitchen_counter", labelKo: "아이보리 조리대", color: 0xefece6 },
  cabinet_sage: { kind: "cabinet", labelKo: "웜 그레이 수납", color: 0x8a8e8a },
  rug_amber: { kind: "rug", labelKo: "웜 샌드 러그", color: 0xb89a78 },
  plant_fiddle: { kind: "plant", labelKo: "관엽식물", color: 0x4a6b52 },
  ceiling_tv_55: { kind: "ceiling_tv", labelKo: "천장형 TV 55", color: 0x1a1c1f },
  vanity_clean: { kind: "vanity", labelKo: "세면대", color: 0xf4f2ee }
};

export function listVariantsForKind(kind) {
  return Object.entries(FURNITURE_VARIANTS)
    .filter(([, v]) => v.kind === kind)
    .map(([id, v]) => ({ id, ...v }));
}

export function getVariant(variantId) {
  return FURNITURE_VARIANTS[variantId] || null;
}
