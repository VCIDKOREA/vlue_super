import type {
  Prisma,
  SpaceHome,
  SpaceHomeVisibility,
  SpaceOnboardingStep,
  SpaceWorldProfile
} from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { prisma } from "../../db/client.js";
import {
  assertAccountGenderBinding,
  assertGenderImmutable,
  getCharacterCatalog,
  mapAccountGenderToCharacter,
  parseStoredCharacter,
  validateCharacterJson,
  type SpaceCharacterJson
} from "./characterCatalog.js";
import { canEditSpaceHome, canViewSpaceHome } from "./spaceWorldAccess.js";
import {
  DEFAULT_HOME_INTERIOR,
  SPACE_BGM_REF_JSON_MAX_CHARS,
  SPACE_DEFAULT_THEME_ID,
  SPACE_ROOM_LAYOUT_JSON_MAX_CHARS,
  SPACE_SECURITY_JSON_MAX_CHARS,
  SPACE_VISIT_HEARTBEAT_TTL_MS,
  resolveHomeVisitorCap
} from "./spaceWorldPolicy.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

export type OnboardingProgress = {
  step: SpaceOnboardingStep;
  hasRegion: boolean;
  hasCharacter: boolean;
  hasDefaultHome: boolean;
  completed: boolean;
  nextAction: "select_region" | "create_character" | "ensure_home" | "enter_world";
};

/** 프로필 필드로부터 온보딩 단계 재계산 (상태 불일치 방지) */
export function computeOnboardingStep(input: {
  logicalRegionCode: string | null;
  characterJson: unknown;
  hasDefaultHome: boolean;
}): OnboardingProgress {
  const hasRegion = Boolean(input.logicalRegionCode);
  const hasCharacter = Boolean(parseStoredCharacter(input.characterJson));
  const hasDefaultHome = Boolean(input.hasDefaultHome);

  if (!hasRegion) {
    return {
      step: "need_region",
      hasRegion,
      hasCharacter,
      hasDefaultHome,
      completed: false,
      nextAction: "select_region"
    };
  }
  if (!hasCharacter) {
    return {
      step: "need_character",
      hasRegion,
      hasCharacter,
      hasDefaultHome,
      completed: false,
      nextAction: "create_character"
    };
  }
  if (!hasDefaultHome) {
    return {
      step: "need_home",
      hasRegion,
      hasCharacter,
      hasDefaultHome,
      completed: false,
      nextAction: "ensure_home"
    };
  }
  return {
    step: "ready",
    hasRegion,
    hasCharacter,
    hasDefaultHome,
    completed: true,
    nextAction: "enter_world"
  };
}

function serializeHome(home: SpaceHome) {
  return {
    id: home.id,
    ownerUserId: home.ownerUserId,
    isDefault: home.isDefault,
    themeId: home.themeId,
    roomLayoutJson: home.roomLayoutJson,
    visibility: home.visibility,
    bgmRefJson: home.bgmRefJson,
    noticeText: home.noticeText,
    noticeUpdatedAt: home.noticeUpdatedAt?.toISOString() ?? null,
    tvMode: home.tvMode,
    tvMetaJson: home.tvMetaJson,
    logicalRegionCode: home.logicalRegionCode,
    visitorCap: resolveHomeVisitorCap(home.visitorCap),
    createdAt: home.createdAt.toISOString(),
    updatedAt: home.updatedAt.toISOString()
  };
}

function serializeProfile(
  profile: SpaceWorldProfile,
  progress: OnboardingProgress,
  defaultHomeId: string | null
) {
  return {
    id: profile.id,
    userId: profile.userId,
    logicalRegionCode: profile.logicalRegionCode,
    characterJson: profile.characterJson,
    characterGenderLockedAt: profile.characterGenderLockedAt?.toISOString() ?? null,
    onboardingStep: progress.step,
    onboardingCompletedAt: profile.onboardingCompletedAt?.toISOString() ?? null,
    defaultHomeId,
    progress
  };
}

async function findDefaultHomeId(userId: string): Promise<string | null> {
  const home = await prisma.spaceHome.findFirst({
    where: { ownerUserId: userId, isDefault: true },
    select: { id: true }
  });
  return home?.id ?? null;
}

/** 없으면 생성. 온보딩 단계는 실제 데이터로 동기화. */
export async function ensureSpaceWorldProfile(userId: string) {
  let profile = await prisma.spaceWorldProfile.findUnique({ where: { userId } });
  if (!profile) {
    profile = await prisma.spaceWorldProfile.create({
      data: { userId, onboardingStep: "need_region" }
    });
  }

  const defaultHomeId = await findDefaultHomeId(userId);
  const progress = computeOnboardingStep({
    logicalRegionCode: profile.logicalRegionCode,
    characterJson: profile.characterJson,
    hasDefaultHome: Boolean(defaultHomeId)
  });

  if (
    profile.onboardingStep !== progress.step ||
    (progress.completed && !profile.onboardingCompletedAt) ||
    (!progress.completed && profile.onboardingCompletedAt)
  ) {
    profile = await prisma.spaceWorldProfile.update({
      where: { id: profile.id },
      data: {
        onboardingStep: progress.step,
        onboardingCompletedAt: progress.completed
          ? profile.onboardingCompletedAt ?? new Date()
          : null
      }
    });
  }

  return { profile, progress, defaultHomeId };
}

export async function bootstrapSpaceWorld(userId: string) {
  const { profile, progress, defaultHomeId } = await ensureSpaceWorldProfile(userId);
  const [regions, userRow, defaultHome] = await Promise.all([
    prisma.spaceWorldRegion.findMany({
      where: { enabled: true },
      orderBy: { sortOrder: "asc" },
      select: { code: true, labelKo: true, sortOrder: true }
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { gender: true }
    }),
    defaultHomeId
      ? prisma.spaceHome.findUnique({ where: { id: defaultHomeId } })
      : Promise.resolve(null)
  ]);

  const accountGender = userRow?.gender ?? null;
  const boundCharacterGender = mapAccountGenderToCharacter(accountGender);
  const hasCharacter = Boolean(parseStoredCharacter(profile.characterJson));

  return {
    ok: true as const,
    profile: serializeProfile(profile, progress, defaultHomeId),
    regions,
    characterCatalog: getCharacterCatalog(),
    accountGender,
    characterGenderPolicy: {
      /** User.gender → 캐릭터 고정값. null이면 최초 선택 허용 */
      lockedTo: boundCharacterGender,
      selectable: !hasCharacter && !boundCharacterGender,
      alreadyCreated: hasCharacter
    },
    defaultHomeId,
    defaultHome: defaultHome ? serializeHome(defaultHome) : null,
    readyForClient: progress.completed
  };
}

export async function setSpaceWorldRegion(userId: string, regionCodeRaw: unknown) {
  const regionCode = String(regionCodeRaw || "").trim();
  if (!regionCode) {
    return { ok: false as const, error: "지역 코드가 필요합니다.", code: "REGION_REQUIRED", status: 400 as const };
  }

  const region = await prisma.spaceWorldRegion.findFirst({
    where: { code: regionCode, enabled: true }
  });
  if (!region) {
    return { ok: false as const, error: "허용되지 않은 지역입니다.", code: "REGION_INVALID", status: 400 as const };
  }

  await ensureSpaceWorldProfile(userId);

  const updated = await prisma.spaceWorldProfile.update({
    where: { userId },
    data: { logicalRegionCode: region.code }
  });

  const defaultHomeId = await findDefaultHomeId(userId);
  const progress = computeOnboardingStep({
    logicalRegionCode: updated.logicalRegionCode,
    characterJson: updated.characterJson,
    hasDefaultHome: Boolean(defaultHomeId)
  });

  const profile = await prisma.spaceWorldProfile.update({
    where: { userId },
    data: {
      onboardingStep: progress.step,
      onboardingCompletedAt: progress.completed ? updated.onboardingCompletedAt ?? new Date() : null
    }
  });

  return {
    ok: true as const,
    profile: serializeProfile(profile, progress, defaultHomeId),
    region: { code: region.code, labelKo: region.labelKo }
  };
}

export async function setSpaceWorldCharacter(userId: string, characterRaw: unknown) {
  const validated = validateCharacterJson(characterRaw);
  if (!validated.ok) {
    return { ok: false as const, error: validated.error, code: validated.code, status: 400 as const };
  }

  const { profile: existing } = await ensureSpaceWorldProfile(userId);
  const prev = parseStoredCharacter(existing.characterJson);
  const genderLock = assertGenderImmutable(prev, validated.value);
  if (genderLock) {
    return { ok: false as const, error: genderLock.error, code: genderLock.code, status: 409 as const };
  }

  const userRow = await prisma.user.findUnique({
    where: { id: userId },
    select: { gender: true }
  });
  const accountBind = assertAccountGenderBinding(userRow?.gender, validated.value, Boolean(prev));
  if (accountBind) {
    return { ok: false as const, error: accountBind.error, code: accountBind.code, status: 409 as const };
  }

  if (!existing.logicalRegionCode) {
    return {
      ok: false as const,
      error: "지역을 먼저 선택해 주세요.",
      code: "NEED_REGION_FIRST",
      status: 400 as const
    };
  }

  const lockGender = !existing.characterGenderLockedAt;
  const updated = await prisma.spaceWorldProfile.update({
    where: { userId },
    data: {
      characterJson: validated.value as Prisma.InputJsonValue,
      ...(lockGender ? { characterGenderLockedAt: new Date() } : {})
    }
  });

  const defaultHomeId = await findDefaultHomeId(userId);
  const progress = computeOnboardingStep({
    logicalRegionCode: updated.logicalRegionCode,
    characterJson: updated.characterJson,
    hasDefaultHome: Boolean(defaultHomeId)
  });

  const profile = await prisma.spaceWorldProfile.update({
    where: { userId },
    data: {
      onboardingStep: progress.step,
      onboardingCompletedAt: progress.completed ? updated.onboardingCompletedAt ?? new Date() : null
    }
  });

  return {
    ok: true as const,
    profile: serializeProfile(profile, progress, defaultHomeId),
    characterJson: validated.value as SpaceCharacterJson
  };
}

/**
 * 기본 HOME 멱등 생성.
 * DB 부분 유니크 + 트랜잭션으로 중복 방지.
 */
export async function ensureDefaultSpaceHome(userId: string) {
  const { profile } = await ensureSpaceWorldProfile(userId);

  if (!profile.logicalRegionCode) {
    return {
      ok: false as const,
      error: "지역을 먼저 선택해 주세요.",
      code: "NEED_REGION_FIRST",
      status: 400 as const
    };
  }
  if (!parseStoredCharacter(profile.characterJson)) {
    return {
      ok: false as const,
      error: "캐릭터를 먼저 생성해 주세요.",
      code: "NEED_CHARACTER_FIRST",
      status: 400 as const
    };
  }

  const existing = await prisma.spaceHome.findFirst({
    where: { ownerUserId: userId, isDefault: true }
  });
  if (existing) {
    const progress = computeOnboardingStep({
      logicalRegionCode: profile.logicalRegionCode,
      characterJson: profile.characterJson,
      hasDefaultHome: true
    });
    await prisma.spaceWorldProfile.update({
      where: { userId },
      data: {
        onboardingStep: progress.step,
        onboardingCompletedAt: progress.completed
          ? profile.onboardingCompletedAt ?? new Date()
          : null
      }
    });
    return {
      ok: true as const,
      created: false,
      home: serializeHome(existing),
      progress
    };
  }

  try {
    let didCreate = false;
    const home = await prisma.$transaction(async (tx) => {
      const again = await tx.spaceHome.findFirst({
        where: { ownerUserId: userId, isDefault: true }
      });
      if (again) {
        await tx.spaceWorldProfile.update({
          where: { userId },
          data: {
            onboardingStep: "ready",
            onboardingCompletedAt: new Date()
          }
        });
        return again;
      }

      const created = await tx.spaceHome.create({
        data: {
          ownerUserId: userId,
          isDefault: true,
          themeId: SPACE_DEFAULT_THEME_ID,
          visibility: "private",
          logicalRegionCode: profile.logicalRegionCode,
          roomLayoutJson: { schema_version: 1, preset: "basic_room_v1" },
          interiorItems: {
            create: DEFAULT_HOME_INTERIOR.map((item) => ({
              itemKey: item.itemKey,
              labelKo: item.labelKo,
              category: item.category,
              sortOrder: item.sortOrder,
              transformJson: item.transformJson
            }))
          }
        }
      });
      didCreate = true;

      await tx.spaceWorldProfile.update({
        where: { userId },
        data: {
          onboardingStep: "ready",
          onboardingCompletedAt: new Date()
        }
      });

      return created;
    });

    const progress = computeOnboardingStep({
      logicalRegionCode: profile.logicalRegionCode,
      characterJson: profile.characterJson,
      hasDefaultHome: true
    });

    return {
      ok: true as const,
      created: didCreate,
      home: serializeHome(home),
      progress
    };
  } catch (err) {
    if (err instanceof PrismaNS.PrismaClientKnownRequestError && err.code === "P2002") {
      const raced = await prisma.spaceHome.findFirst({
        where: { ownerUserId: userId, isDefault: true }
      });
      if (raced) {
        const progress = computeOnboardingStep({
          logicalRegionCode: profile.logicalRegionCode,
          characterJson: profile.characterJson,
          hasDefaultHome: true
        });
        await prisma.spaceWorldProfile.update({
          where: { userId },
          data: {
            onboardingStep: "ready",
            onboardingCompletedAt: new Date()
          }
        });
        return {
          ok: true as const,
          created: false,
          home: serializeHome(raced),
          progress
        };
      }
    }
    throw err;
  }
}

export async function getSpaceHome(userId: string, homeId: string) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }

  const home = await prisma.spaceHome.findUnique({
    where: { id: homeId },
    include: {
      interiorItems: { orderBy: { sortOrder: "asc" } }
    }
  });
  if (!home) {
    return { ok: false as const, error: "HOME을 찾을 수 없습니다.", code: "HOME_NOT_FOUND", status: 404 as const };
  }

  const access = await canViewSpaceHome({
    viewerUserId: userId,
    ownerUserId: home.ownerUserId,
    visibility: home.visibility
  });
  if (!access.ok) {
    return { ok: false as const, error: access.error, code: access.code, status: access.status };
  }

  return {
    ok: true as const,
    isOwner: access.isOwner,
    home: {
      ...serializeHome(home),
      interiorItems: home.interiorItems.map((it) => ({
        id: it.id,
        itemKey: it.itemKey,
        labelKo: it.labelKo,
        category: it.category,
        transformJson: it.transformJson,
        infoJson: it.infoJson,
        sortOrder: it.sortOrder
      }))
    }
  };
}

const PATCHABLE_VISIBILITIES: SpaceHomeVisibility[] = ["public", "friends", "private"];

function jsonSizeOk(value: unknown, maxChars: number): boolean {
  try {
    return JSON.stringify(value).length <= maxChars;
  } catch {
    return false;
  }
}

export async function patchSpaceHome(userId: string, homeId: string, body: Record<string, unknown>) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }

  const home = await prisma.spaceHome.findUnique({ where: { id: homeId } });
  if (!home) {
    return { ok: false as const, error: "HOME을 찾을 수 없습니다.", code: "HOME_NOT_FOUND", status: 404 as const };
  }
  if (!canEditSpaceHome(userId, home.ownerUserId)) {
    return { ok: false as const, error: "HOME 소유자만 수정할 수 있습니다.", code: "HOME_FORBIDDEN", status: 403 as const };
  }

  const data: Prisma.SpaceHomeUpdateInput = {};

  if (body.visibility !== undefined) {
    const v = String(body.visibility);
    if (!PATCHABLE_VISIBILITIES.includes(v as SpaceHomeVisibility)) {
      return { ok: false as const, error: "잘못된 공개 범위입니다.", code: "VISIBILITY_INVALID", status: 400 as const };
    }
    data.visibility = v as SpaceHomeVisibility;
  }

  if (body.noticeText !== undefined) {
    if (body.noticeText === null) {
      data.noticeText = null;
      data.noticeUpdatedAt = new Date();
    } else {
      const text = String(body.noticeText);
      if (text.length > 500) {
        return { ok: false as const, error: "공지 문구가 너무 깁니다.", code: "NOTICE_TOO_LONG", status: 400 as const };
      }
      data.noticeText = text;
      data.noticeUpdatedAt = new Date();
    }
  }

  if (body.bgmRefJson !== undefined) {
    if (body.bgmRefJson === null) {
      data.bgmRefJson = PrismaNS.JsonNull;
    } else if (!jsonSizeOk(body.bgmRefJson, SPACE_BGM_REF_JSON_MAX_CHARS)) {
      return { ok: false as const, error: "BGM 설정이 너무 큽니다.", code: "BGM_TOO_LARGE", status: 400 as const };
    } else {
      data.bgmRefJson = body.bgmRefJson as Prisma.InputJsonValue;
    }
  }

  if (body.roomLayoutJson !== undefined) {
    if (body.roomLayoutJson === null) {
      data.roomLayoutJson = PrismaNS.JsonNull;
    } else if (!jsonSizeOk(body.roomLayoutJson, SPACE_ROOM_LAYOUT_JSON_MAX_CHARS)) {
      return {
        ok: false as const,
        error: "레이아웃 데이터가 너무 큽니다.",
        code: "LAYOUT_TOO_LARGE",
        status: 400 as const
      };
    } else {
      data.roomLayoutJson = body.roomLayoutJson as Prisma.InputJsonValue;
    }
  }

  if (body.visitorCap !== undefined) {
    if (body.visitorCap === null) {
      data.visitorCap = null;
    } else {
      const n = Number(body.visitorCap);
      if (!Number.isFinite(n) || n < 1 || n > 500) {
        return { ok: false as const, error: "visitorCap 범위가 올바르지 않습니다.", code: "VISITOR_CAP_INVALID", status: 400 as const };
      }
      data.visitorCap = Math.floor(n);
    }
  }

  // themeId / isDefault / owner 변경은 Phase 3-1에서 비허용
  if (Object.keys(data).length === 0) {
    return { ok: false as const, error: "수정할 필드가 없습니다.", code: "NO_PATCH_FIELDS", status: 400 as const };
  }

  const updated = await prisma.spaceHome.update({ where: { id: homeId }, data });
  return { ok: true as const, home: serializeHome(updated) };
}

/** 민감 보안 상세(좌표·사각지대 등) 공개 API 제외 */
const SECURITY_PUBLIC_KEYS = new Set([
  "schema_version",
  "disclosureSource",
  "selfReportedSummary",
  "officialCertIssuer",
  "officialCertType",
  "officialCertValidFrom",
  "officialCertValidTo",
  "officialCertVerificationStatus",
  "officialCertLastCheckedAt",
  "cctvDeclared",
  "securityContactHint"
]);

const SECURITY_FORBIDDEN_KEYS = [
  "cctvLocations",
  "blindSpots",
  "entryWeakPoints",
  "cameraCoordinates",
  "floorPlanSecurity",
  "alarmCodes"
];

function sanitizeSecurityJsonForPublic(raw: unknown): Record<string, unknown> | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  for (const bad of SECURITY_FORBIDDEN_KEYS) {
    if (bad in src) {
      /* strip — never expose */
    }
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (SECURITY_PUBLIC_KEYS.has(k)) out[k] = v;
  }
  return out;
}

export async function getSpaceWorldStore(userId: string, storeId: string) {
  if (!isUuid(storeId)) {
    return { ok: false as const, error: "잘못된 매장 ID입니다.", code: "STORE_INVALID_ID", status: 400 as const };
  }

  const store = await prisma.spaceWorldStore.findUnique({ where: { id: storeId } });
  if (!store) {
    return { ok: false as const, error: "매장을 찾을 수 없습니다.", code: "STORE_NOT_FOUND", status: 404 as const };
  }

  // 비공개(draft)는 소유자만
  if (store.listingStatus !== "published" && store.ownerUserId !== userId) {
    return { ok: false as const, error: "매장을 조회할 수 없습니다.", code: "STORE_FORBIDDEN", status: 403 as const };
  }

  let officialAccount: { id: string; companyNameLocked: string; status: string } | null = null;
  if (store.officialAccountId) {
    const oa = await prisma.officialAccount.findUnique({
      where: { id: store.officialAccountId },
      select: { id: true, companyNameLocked: true, status: true }
    });
    if (oa) {
      officialAccount = {
        id: oa.id,
        companyNameLocked: oa.companyNameLocked,
        status: oa.status
      };
    }
  }

  let storeProfile: { id: string; displayName: string } | null = null;
  if (store.storeProfileId) {
    const sp = await prisma.storeProfile.findUnique({
      where: { id: store.storeProfileId },
      select: { id: true, displayName: true }
    });
    if (sp) storeProfile = sp;
  }

  const securityPublic = sanitizeSecurityJsonForPublic(store.securityJson);
  if (securityPublic && jsonSizeOk(securityPublic, SPACE_SECURITY_JSON_MAX_CHARS) === false) {
    /* already stored — still return sanitized subset */
  }

  const disclosureStatus = store.securityDisclosureStatus;
  const isOfficialVerified =
    disclosureStatus === "verified" &&
    securityPublic?.officialCertVerificationStatus === "verified";

  return {
    ok: true as const,
    store: {
      id: store.id,
      displayName: store.displayName,
      introText: store.introText,
      logicalRegionCode: store.logicalRegionCode,
      listingStatus: store.listingStatus,
      officialAccountLinked: Boolean(officialAccount),
      officialAccount,
      storeProfileLinked: Boolean(storeProfile),
      storeProfile,
      securityDisclosure: {
        status: disclosureStatus,
        /** 자가기입 ≠ VLUE/공식 검증 */
        isSelfReportedOnly:
          disclosureStatus === "self_reported" || disclosureStatus === "under_review",
        isOfficiallyVerified: Boolean(isOfficialVerified),
        reviewedAt: store.securityReviewedAt?.toISOString() ?? null,
        /** 반려 사유는 소유자에게만 */
        reviewNote: store.ownerUserId === userId ? store.securityReviewNote : null,
        publicSummary: securityPublic
      },
      createdAt: store.createdAt.toISOString(),
      updatedAt: store.updatedAt.toISOString()
    }
  };
}

/** 만료된 active 방문 세션을 expired로 전환 */
export async function expireStaleSpaceHomeVisits(now = new Date()): Promise<number> {
  const result = await prisma.spaceHomeVisit.updateMany({
    where: {
      status: "active",
      expiresAt: { lte: now }
    },
    data: {
      status: "expired",
      leftAt: now
    }
  });
  return result.count;
}

export function computeVisitExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + SPACE_VISIT_HEARTBEAT_TTL_MS);
}

export async function countActiveVisitors(homeId: string): Promise<number> {
  await expireStaleSpaceHomeVisits();
  return prisma.spaceHomeVisit.count({
    where: { homeId, status: "active" }
  });
}
