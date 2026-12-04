import { prisma } from "../../db/client.js";
import { familyProtectionDb } from "../../db/familyProtectionDb.js";
import { canRegisterFamilyMembers } from "./familyProtectionPaidGate.js";
import {
  MAX_FAMILY_MEMBERS,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW
} from "@vlue/shared";

/** 가족보호 대상자 등록 상한 (관리자 제외) */
export const FAMILY_BASE_MAX_MEMBERS = MAX_FAMILY_MEMBERS;
/** @deprecated 확장 팩 폐지 — 상한은 MAX_FAMILY_MEMBERS 단일 */
export const FAMILY_EXTENDED_MAX_MEMBERS = MAX_FAMILY_MEMBERS;
export const FAMILY_ADDON_PER_MEMBER_KRW = PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW;

export type FamilyProtectionSlotSnapshot = {
  guardianCount: number;
  wardCount: number;
  memberCount: number;
  baseMaxMembers: number;
  extendedMaxMembers: number;
  maxMembers: number;
  activeFamilySlots: number;
  scheduledFamilySlots: number;
  addonPerMemberKrw: number;
  monthlyAddonEstimateKrw: number;
  /** @deprecated 확장 팩 폐지 — 항상 false */
  extraMemberPackActive: boolean;
  canInvite: boolean;
  isAtBaseLimit: boolean;
  needsExtension: boolean;
  isAtExtendedLimit: boolean;
  blockReason: string | null;
  blockCode: string | null;
  isPaid: boolean;
};

async function countGuardianWards(guardianUserId: string): Promise<number> {
  return familyProtectionDb.familyProtectionLink.count({
    where: {
      guardianUserId,
      status: { in: ["pending", "active"] }
    }
  });
}

async function readSeatBilling(guardianUserId: string): Promise<{
  activeFamilySlots: number;
  scheduledFamilySlots: number;
}> {
  try {
    const row = await familyProtectionDb.familyProtectionSettings.findUnique({
      where: { userId: guardianUserId },
      select: {
        activeFamilySlots: true,
        scheduledFamilySlots: true
      } as any
    });
    return {
      activeFamilySlots: Math.max(0, Number((row as any)?.activeFamilySlots) || 0),
      scheduledFamilySlots: Math.max(0, Number((row as any)?.scheduledFamilySlots) || 0)
    };
  } catch {
    return { activeFamilySlots: 0, scheduledFamilySlots: 0 };
  }
}

export function buildFamilyProtectionSlots(input: {
  paid: { ok: boolean; reason?: string };
  wardCount: number;
  activeFamilySlots?: number;
  scheduledFamilySlots?: number;
}): FamilyProtectionSlotSnapshot {
  const paid = input.paid;
  const wardCount = Math.max(0, Number(input.wardCount) || 0);
  const guardianCount = 1;
  const memberCount = guardianCount + wardCount;
  /* 기존 연동 가족은 슬롯으로 인정(레거시 호환). 신규 추가는 결제 슬롯 필요 */
  const billedSlots = Math.min(
    MAX_FAMILY_MEMBERS,
    Math.floor(Number(input.activeFamilySlots) || 0)
  );
  const activeFamilySlots = Math.max(wardCount, billedSlots);
  const scheduledFamilySlots = Math.max(
    0,
    Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(input.scheduledFamilySlots) || 0))
  );
  const maxMembers = paid.ok ? MAX_FAMILY_MEMBERS + 1 : 0; /* +1 guardian */
  const wardCap = paid.ok ? MAX_FAMILY_MEMBERS : 0;

  if (!paid.ok) {
    return {
      guardianCount,
      wardCount,
      memberCount,
      baseMaxMembers: MAX_FAMILY_MEMBERS,
      extendedMaxMembers: MAX_FAMILY_MEMBERS,
      maxMembers: 0,
      activeFamilySlots: 0,
      scheduledFamilySlots: 0,
      addonPerMemberKrw: FAMILY_ADDON_PER_MEMBER_KRW,
      monthlyAddonEstimateKrw: 0,
      extraMemberPackActive: false,
      canInvite: false,
      isAtBaseLimit: false,
      needsExtension: false,
      isAtExtendedLimit: false,
      blockReason:
        "기본(월 2,200원) 또는 개인 DCC(월 5,600원) 이용 후 가족보호 옵션(인당 월 700원)을 추가해 주세요.",
      blockCode: "FAMILY_FREE_TIER",
      isPaid: false
    };
  }

  const isAtLimit = wardCount >= wardCap;
  const canInvite = wardCount < wardCap && activeFamilySlots > wardCount;
  let blockReason: string | null = null;
  let blockCode: string | null = null;

  if (isAtLimit) {
    blockReason = `가족보호 대상자는 최대 ${MAX_FAMILY_MEMBERS}명까지 등록할 수 있습니다.`;
    blockCode = "FAMILY_SLOT_MAX";
  } else if (activeFamilySlots <= wardCount) {
    blockReason =
      "결제된 가족보호 슬롯이 부족합니다. 인원 추가 후 700원/인 결제를 진행해 주세요.";
    blockCode = "FAMILY_SLOT_NEEDS_PAYMENT";
  }

  return {
    guardianCount,
    wardCount,
    memberCount,
    baseMaxMembers: MAX_FAMILY_MEMBERS,
    extendedMaxMembers: MAX_FAMILY_MEMBERS,
    maxMembers,
    activeFamilySlots,
    scheduledFamilySlots,
    addonPerMemberKrw: FAMILY_ADDON_PER_MEMBER_KRW,
    monthlyAddonEstimateKrw: activeFamilySlots * FAMILY_ADDON_PER_MEMBER_KRW,
    extraMemberPackActive: false,
    canInvite,
    isAtBaseLimit: isAtLimit,
    needsExtension: false,
    isAtExtendedLimit: isAtLimit,
    blockReason,
    blockCode,
    isPaid: true
  };
}

/** 가족 보호 인원 현황 (보호자 기준) */
export async function getFamilyProtectionSlots(
  guardianUserId: string
): Promise<FamilyProtectionSlotSnapshot> {
  const [paid, wardCount, seats] = await Promise.all([
    canRegisterFamilyMembers(guardianUserId),
    countGuardianWards(guardianUserId),
    readSeatBilling(guardianUserId)
  ]);
  return buildFamilyProtectionSlots({
    paid,
    wardCount,
    activeFamilySlots: seats.activeFamilySlots,
    scheduledFamilySlots: seats.scheduledFamilySlots
  });
}

/** 초대 1건 추가 시 슬롯 여유 확인 */
export async function assertCanInviteFamilyMember(
  guardianUserId: string,
  wardUserId: string
): Promise<{ ok: true } | { ok: false; error: string; code: string }> {
  const existing = await familyProtectionDb.familyProtectionLink.findUnique({
    where: {
      guardianUserId_wardUserId: { guardianUserId, wardUserId }
    },
    select: { status: true }
  });
  if (existing && existing.status !== "revoked") {
    return { ok: true };
  }

  const slots = await getFamilyProtectionSlots(guardianUserId);
  if (slots.canInvite) return { ok: true };

  return {
    ok: false,
    error: slots.blockReason || "가족 초대가 제한되었습니다.",
    code: slots.blockCode || "FAMILY_SLOT_LIMIT"
  };
}

void prisma;
