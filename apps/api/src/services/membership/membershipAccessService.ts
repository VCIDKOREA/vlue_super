import { prisma } from "../../db/client.js";
import { loadPricingConfig } from "../pricing/pricingConfigService.js";
import { getBroadcastLineForUser } from "./broadcastLineService.js";

export type MembershipAccessSnapshot = {
  hasPrimarySoho: boolean;
  hasBroadcastAddon: boolean;
  /** DCC 추가 옵션/포함 여부 (중복 결제 가드) */
  hasDccAddon: boolean;
  isOfficialOrg: boolean;
  adminCompApproved: boolean;
  hasB2bLine: boolean;
  canUseChat: boolean;
  canUseShopping: boolean;
  canBroadcastDigitalCard: boolean;
  primaryMonthlyKrw: number;
  broadcastMonthlyKrw: number;
};

/**
 * Primary(개인 유료 2,200) — 채팅·쇼핑 등 핵심
 * DCC 추가(1,100) — 옵션/추가결제
 * 공식 기관·기업(14,100) — DCC 포함
 */
export async function resolveMembershipAccess(userId: string): Promise<MembershipAccessSnapshot> {
  const cfg = await loadPricingConfig();
  const primaryKrw = cfg.plans.soho_activity.monthlyKrw;
  const dccKrw =
    cfg.plans.dcc_addon?.monthlyKrw ?? cfg.plans.soho_broadcast_addon.monthlyKrw;
  const officialKrw = cfg.plans.b2b_full_package.monthlyKrw;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicHandle: true }
  });
  const { isPlatformCeoHandle } = await import("../admin/platformAccountRoles.js");
  if (isPlatformCeoHandle(user?.publicHandle)) {
    return {
      hasPrimarySoho: true,
      hasBroadcastAddon: true,
      hasDccAddon: true,
      isOfficialOrg: true,
      adminCompApproved: false,
      hasB2bLine: false,
      canUseChat: true,
      canUseShopping: true,
      canBroadcastDigitalCard: true,
      primaryMonthlyKrw: primaryKrw,
      broadcastMonthlyKrw: dccKrw
    };
  }

  const [activeSub, corp, broadcast] = await Promise.all([
    prisma.userSubscription.findFirst({
      where: { userId, status: "active" },
      orderBy: { createdAt: "desc" }
    }),
    prisma.userCorporateMembership.findUnique({
      where: { userId },
      select: { enterpriseId: true }
    }),
    getBroadcastLineForUser(userId)
  ]);

  const sub = activeSub as Record<string, unknown> | null;
  const hasB2bLine = Boolean(corp?.enterpriseId);
  const paidAmount = Number(sub?.amountKrw ?? 0) || 0;
  const adminCompApproved = Boolean(sub?.adminCompApproved);
  const isOfficialOrg =
    Boolean(sub?.isOfficialOrg) ||
    paidAmount === officialKrw ||
    adminCompApproved ||
    hasB2bLine;

  const hasPrimarySoho =
    paidAmount === primaryKrw ||
    paidAmount === primaryKrw + dccKrw ||
    paidAmount === 3300 ||
    Boolean(sub?.isPersonalCombo) ||
    isOfficialOrg;

  const broadcastPaid = Boolean(
    broadcast?.paidAt && (broadcast.status === "active" || broadcast.status === "paused")
  );
  const hasDccAddon =
    Boolean(sub?.isDccAddon) ||
    paidAmount === dccKrw ||
    paidAmount === primaryKrw + dccKrw ||
    paidAmount === 3300 ||
    paidAmount === 1100 ||
    isOfficialOrg ||
    broadcastPaid;

  const hasBroadcastAddon = hasDccAddon;

  const canBroadcastDigitalCard = Boolean(
    broadcast?.status === "active" &&
      broadcast.broadcastEnabled &&
      broadcast.phoneVerified &&
      broadcast.paidAt
  );

  return {
    hasPrimarySoho,
    hasBroadcastAddon,
    hasDccAddon,
    isOfficialOrg,
    adminCompApproved,
    hasB2bLine,
    canUseChat: hasPrimarySoho || hasB2bLine,
    canUseShopping: hasPrimarySoho || hasB2bLine,
    canBroadcastDigitalCard,
    primaryMonthlyKrw: primaryKrw,
    broadcastMonthlyKrw: dccKrw
  };
}

/** DB 미연결 등 — 발신번호 파일 저장소 기준 폴백 */
export async function resolveMembershipAccessSafe(userId: string): Promise<MembershipAccessSnapshot> {
  try {
    return await resolveMembershipAccess(userId);
  } catch (err) {
    console.warn("[membership-access] fallback", err);
    const cfg = await loadPricingConfig();
    const broadcast = await getBroadcastLineForUser(userId);
    const broadcastPaid = Boolean(
      broadcast?.paidAt && (broadcast.status === "active" || broadcast.status === "paused")
    );
    const canBroadcast = Boolean(
      broadcast?.status === "active" &&
        broadcast.broadcastEnabled &&
        broadcast.phoneVerified &&
        broadcast.paidAt
    );
    const devRelax = process.env.NODE_ENV !== "production";
    const dccKrw =
      cfg.plans.dcc_addon?.monthlyKrw ?? cfg.plans.soho_broadcast_addon.monthlyKrw;
    return {
      hasPrimarySoho: devRelax,
      hasBroadcastAddon: broadcastPaid,
      hasDccAddon: broadcastPaid,
      isOfficialOrg: false,
      adminCompApproved: false,
      hasB2bLine: false,
      canUseChat: devRelax,
      canUseShopping: devRelax,
      canBroadcastDigitalCard: canBroadcast,
      primaryMonthlyKrw: cfg.plans.soho_activity.monthlyKrw,
      broadcastMonthlyKrw: dccKrw
    };
  }
}

export async function assertPrimaryFeatureAccess(userId: string, feature: "chat" | "shopping") {
  const access = await resolveMembershipAccess(userId);
  const ok = feature === "chat" ? access.canUseChat : access.canUseShopping;
  if (!ok) {
    throw new Error(
      `SOHO 활동형(월 ${access.primaryMonthlyKrw.toLocaleString("ko-KR")}원) 또는 B2B 회선이 필요합니다.`
    );
  }
  return access;
}

export async function assertBroadcastFeatureAccess(userId: string) {
  const access = await resolveMembershipAccess(userId);
  if (!access.canBroadcastDigitalCard) {
    throw new Error(
      `영업 송출 옵션(월 ${access.broadcastMonthlyKrw.toLocaleString("ko-KR")}원) 결제 및 발신번호 인증이 필요합니다.`
    );
  }
  if (!access.hasPrimarySoho) {
    throw new Error("영업 송출 옵션은 SOHO 활동형 Primary 계정이 먼저 필요합니다.");
  }
  return access;
}
