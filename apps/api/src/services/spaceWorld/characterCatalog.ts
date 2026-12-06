import {
  SPACE_CHARACTER_JSON_MAX_CHARS,
  SPACE_CHARACTER_SCHEMA_VERSION
} from "./spaceWorldPolicy.js";

export const SPACE_CHARACTER_GENDERS = ["m", "f", "n"] as const;
export type SpaceCharacterGender = (typeof SPACE_CHARACTER_GENDERS)[number];

export const SPACE_HAIR_OPTIONS = [
  "hair_basic_short",
  "hair_basic_medium",
  "hair_basic_long"
] as const;

export const SPACE_OUTFIT_OPTIONS = [
  "outfit_basic_casual",
  "outfit_basic_smart",
  "outfit_basic_sport"
] as const;

export const SPACE_FACE_OPTIONS = ["face_basic_01", "face_basic_02"] as const;

export type SpaceCharacterJson = {
  schema_version: number;
  gender: SpaceCharacterGender;
  hair: (typeof SPACE_HAIR_OPTIONS)[number];
  outfit: (typeof SPACE_OUTFIT_OPTIONS)[number];
  face?: (typeof SPACE_FACE_OPTIONS)[number];
};

export type CharacterValidationOk = { ok: true; value: SpaceCharacterJson };
export type CharacterValidationErr = { ok: false; error: string; code: string };
export type CharacterValidationResult = CharacterValidationOk | CharacterValidationErr;

function isOneOf<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v);
}

/** 허용 옵션 카탈로그 (클라이언트 온보딩 UI용) */
export function getCharacterCatalog() {
  return {
    schemaVersion: SPACE_CHARACTER_SCHEMA_VERSION,
    genders: [...SPACE_CHARACTER_GENDERS],
    hair: [...SPACE_HAIR_OPTIONS],
    outfits: [...SPACE_OUTFIT_OPTIONS],
    faces: [...SPACE_FACE_OPTIONS]
  };
}

/**
 * 캐릭터 JSON 서버 검증.
 * - schema_version 고정
 * - 허용 옵션만
 * - 크기 제한
 * - 알 수 없는 키 거부
 */
export function validateCharacterJson(input: unknown): CharacterValidationResult {
  if (input == null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "캐릭터 데이터가 올바르지 않습니다.", code: "CHARACTER_INVALID" };
  }

  const raw = input as Record<string, unknown>;
  const allowedKeys = new Set(["schema_version", "gender", "hair", "outfit", "face"]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) {
      return { ok: false, error: `허용되지 않은 필드: ${key}`, code: "CHARACTER_UNKNOWN_FIELD" };
    }
  }

  const schemaVersion = Number(raw.schema_version);
  if (schemaVersion !== SPACE_CHARACTER_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `지원하지 않는 캐릭터 스키마 버전입니다. (필요: ${SPACE_CHARACTER_SCHEMA_VERSION})`,
      code: "CHARACTER_SCHEMA_VERSION"
    };
  }

  if (!isOneOf(raw.gender, SPACE_CHARACTER_GENDERS)) {
    return { ok: false, error: "허용되지 않은 성별 값입니다.", code: "CHARACTER_GENDER" };
  }
  if (!isOneOf(raw.hair, SPACE_HAIR_OPTIONS)) {
    return { ok: false, error: "허용되지 않은 헤어스타일입니다.", code: "CHARACTER_HAIR" };
  }
  if (!isOneOf(raw.outfit, SPACE_OUTFIT_OPTIONS)) {
    return { ok: false, error: "허용되지 않은 의상입니다.", code: "CHARACTER_OUTFIT" };
  }

  let face: SpaceCharacterJson["face"];
  if (raw.face !== undefined) {
    if (!isOneOf(raw.face, SPACE_FACE_OPTIONS)) {
      return { ok: false, error: "허용되지 않은 얼굴 옵션입니다.", code: "CHARACTER_FACE" };
    }
    face = raw.face;
  }

  const value: SpaceCharacterJson = {
    schema_version: SPACE_CHARACTER_SCHEMA_VERSION,
    gender: raw.gender,
    hair: raw.hair,
    outfit: raw.outfit,
    ...(face ? { face } : {})
  };

  const serialized = JSON.stringify(value);
  if (serialized.length > SPACE_CHARACTER_JSON_MAX_CHARS) {
    return { ok: false, error: "캐릭터 데이터가 너무 큽니다.", code: "CHARACTER_TOO_LARGE" };
  }

  return { ok: true, value };
}

/**
 * 성별 잠금 후 변경 시도 여부.
 * existingGender가 있고 newGender가 다르면 거부.
 */
export function assertGenderImmutable(
  existing: SpaceCharacterJson | null | undefined,
  next: SpaceCharacterJson
): CharacterValidationErr | null {
  if (!existing?.gender) return null;
  if (existing.gender !== next.gender) {
    return {
      ok: false,
      error: "캐릭터 성별은 최초 생성 이후 변경할 수 없습니다.",
      code: "CHARACTER_GENDER_LOCKED"
    };
  }
  return null;
}

export function parseStoredCharacter(raw: unknown): SpaceCharacterJson | null {
  const v = validateCharacterJson(raw);
  return v.ok ? v.value : null;
}

/** User.gender (M/F) → 캐릭터 gender (m/f). 없거나 불명이면 null. */
export function mapAccountGenderToCharacter(accountGender: string | null | undefined): "m" | "f" | null {
  const g = String(accountGender || "")
    .trim()
    .toUpperCase();
  if (g === "M") return "m";
  if (g === "F") return "f";
  return null;
}

/**
 * Phase 3-2A: User.gender가 있으면 최초 생성 시 해당 성별로 고정.
 * User.gender 없을 때만 m/f/n 선택 허용.
 * (캐릭터 잠금 이후 변경 금지는 assertGenderImmutable)
 */
export function assertAccountGenderBinding(
  accountGender: string | null | undefined,
  next: SpaceCharacterJson,
  alreadyHasCharacter: boolean
): CharacterValidationErr | null {
  if (alreadyHasCharacter) return null;
  const locked = mapAccountGenderToCharacter(accountGender);
  if (!locked) return null;
  if (next.gender !== locked) {
    return {
      ok: false,
      error:
        locked === "m"
          ? "본인인증 성별이 남성이므로 남성 캐릭터만 생성할 수 있습니다."
          : "본인인증 성별이 여성이므로 여성 캐릭터만 생성할 수 있습니다.",
      code: "CHARACTER_GENDER_ACCOUNT_BOUND"
    };
  }
  return null;
}
