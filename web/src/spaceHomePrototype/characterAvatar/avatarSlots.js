/**
 * 교체 가능 슬롯 ID — 향후 꾸미기/상품 연동용.
 * 이번 Phase는 기본 변형만 제공.
 */

export const AVATAR_SLOTS = Object.freeze({
  body: "CharacterBody",
  head: "CharacterHead",
  face: "CharacterFace",
  hair: "CharacterHair",
  top: "CharacterTop",
  bottom: "CharacterBottom",
  shoes: "CharacterShoes",
  accessories: "CharacterAccessories"
});

/** 기본 SPACE HOME 소유자 아바타 (콘셉트: 세미 리얼 여성) */
export const DEFAULT_AVATAR_LOADOUT = Object.freeze({
  body: "body_semi_f_v1",
  head: "head_soft_oval_v1",
  face: "face_bright_v1",
  hair: "hair_long_wave_brown_v1",
  top: "top_cream_offshoulder_knit_v1",
  bottom: "bottom_plaid_pleats_v1",
  shoes: "shoes_white_platform_v1",
  accessories: "acc_none"
});

export const AVATAR_VARIANT_META = Object.freeze({
  body_semi_f_v1: { slot: "body", labelKo: "세미 리얼 기본 체형" },
  head_soft_oval_v1: { slot: "head", labelKo: "소프트 타원 두상" },
  face_bright_v1: { slot: "face", labelKo: "밝은 표정" },
  hair_long_wave_brown_v1: { slot: "hair", labelKo: "롱 웨이브 브라운" },
  top_cream_offshoulder_knit_v1: { slot: "top", labelKo: "크림 오프숄더 니트" },
  bottom_plaid_pleats_v1: { slot: "bottom", labelKo: "체크 플리츠 스커트" },
  shoes_white_platform_v1: { slot: "shoes", labelKo: "화이트 플랫폼 스니커즈" },
  acc_none: { slot: "accessories", labelKo: "액세서리 없음" }
});

/**
 * localStorage characterJson → loadout 병합.
 * @param {object|null} characterJson
 */
export function resolveAvatarLoadout(characterJson) {
  const base = { ...DEFAULT_AVATAR_LOADOUT };
  if (!characterJson) return base;
  if (characterJson.loadout && typeof characterJson.loadout === "object") {
    return { ...base, ...characterJson.loadout };
  }
  // 레거시 키 매핑
  if (characterJson.hair?.includes("long") || characterJson.hair === "hair_long_wave") {
    base.hair = "hair_long_wave_brown_v1";
  }
  if (characterJson.outfit === "outfit_basic_casual" || characterJson.gender === "f") {
    base.top = "top_cream_offshoulder_knit_v1";
    base.bottom = "bottom_plaid_pleats_v1";
  }
  return base;
}
