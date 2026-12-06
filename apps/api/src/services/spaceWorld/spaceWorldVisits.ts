import { prisma } from "../../db/client.js";
import { canViewSpaceHome } from "./spaceWorldAccess.js";
import {
  computeVisitExpiry,
  countActiveVisitors,
  expireStaleSpaceHomeVisits,
  isUuid
} from "./spaceWorldService.js";
import { resolveHomeVisitorCap } from "./spaceWorldPolicy.js";

function serializeVisit(row: {
  id: string;
  homeId: string;
  visitorUserId: string;
  status: string;
  clientSurface: string | null;
  joinedAt: Date;
  lastHeartbeatAt: Date;
  expiresAt: Date;
  leftAt: Date | null;
}) {
  return {
    id: row.id,
    homeId: row.homeId,
    visitorUserId: row.visitorUserId,
    status: row.status,
    clientSurface: row.clientSurface,
    joinedAt: row.joinedAt.toISOString(),
    lastHeartbeatAt: row.lastHeartbeatAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    leftAt: row.leftAt?.toISOString() ?? null
  };
}

/**
 * 동일 회원·동일 HOME: active 세션이 있으면 재사용(갱신).
 * 소유자도 동일 정책으로 세션을 가진다.
 */
export async function joinSpaceHomeVisit(
  userId: string,
  homeId: string,
  clientSurface?: string
) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }

  await expireStaleSpaceHomeVisits();

  const home = await prisma.spaceHome.findUnique({ where: { id: homeId } });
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

  const existing = await prisma.spaceHomeVisit.findFirst({
    where: { homeId, visitorUserId: userId, status: "active" }
  });

  const now = new Date();
  const expiresAt = computeVisitExpiry(now);
  const surface =
    typeof clientSurface === "string" && clientSurface.trim()
      ? clientSurface.trim().slice(0, 32)
      : null;

  if (existing) {
    const refreshed = await prisma.spaceHomeVisit.update({
      where: { id: existing.id },
      data: {
        lastHeartbeatAt: now,
        expiresAt,
        ...(surface ? { clientSurface: surface } : {})
      }
    });
    const visitorCount = await countActiveVisitors(homeId);
    return {
      ok: true as const,
      reused: true,
      isOwner: access.isOwner,
      visit: serializeVisit(refreshed),
      visitorCount,
      visitorCap: resolveHomeVisitorCap(home.visitorCap)
    };
  }

  const visitorCount = await countActiveVisitors(homeId);
  const cap = resolveHomeVisitorCap(home.visitorCap);
  // 소유자 재입장도 카운트에 포함. 정원 초과 시 신규 세션 거부.
  if (visitorCount >= cap) {
    return {
      ok: false as const,
      error: "HOME 동시접속 인원이 가득 찼습니다.",
      code: "HOME_VISITOR_CAP",
      status: 409 as const,
      visitorCount,
      visitorCap: cap
    };
  }

  const created = await prisma.spaceHomeVisit.create({
    data: {
      homeId,
      visitorUserId: userId,
      status: "active",
      clientSurface: surface,
      joinedAt: now,
      lastHeartbeatAt: now,
      expiresAt
    }
  });

  return {
    ok: true as const,
    reused: false,
    isOwner: access.isOwner,
    visit: serializeVisit(created),
    visitorCount: visitorCount + 1,
    visitorCap: cap
  };
}

export async function heartbeatSpaceHomeVisit(
  userId: string,
  homeId: string,
  visitIdRaw: unknown
) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }
  const visitId = String(visitIdRaw || "").trim();
  if (!isUuid(visitId)) {
    return { ok: false as const, error: "방문 세션 ID가 필요합니다.", code: "VISIT_ID_REQUIRED", status: 400 as const };
  }

  await expireStaleSpaceHomeVisits();

  const visit = await prisma.spaceHomeVisit.findUnique({ where: { id: visitId } });
  if (!visit || visit.homeId !== homeId) {
    return { ok: false as const, error: "방문 세션을 찾을 수 없습니다.", code: "VISIT_NOT_FOUND", status: 404 as const };
  }
  if (visit.visitorUserId !== userId) {
    return { ok: false as const, error: "본인 세션만 갱신할 수 있습니다.", code: "VISIT_FORBIDDEN", status: 403 as const };
  }
  if (visit.status !== "active") {
    return {
      ok: false as const,
      error: "종료되었거나 만료된 세션입니다.",
      code: "VISIT_INACTIVE",
      status: 409 as const
    };
  }

  const now = new Date();
  if (visit.expiresAt.getTime() <= now.getTime()) {
    await prisma.spaceHomeVisit.update({
      where: { id: visit.id },
      data: { status: "expired", leftAt: now }
    });
    return { ok: false as const, error: "방문 세션이 만료되었습니다.", code: "VISIT_EXPIRED", status: 409 as const };
  }

  const refreshed = await prisma.spaceHomeVisit.update({
    where: { id: visit.id },
    data: {
      lastHeartbeatAt: now,
      expiresAt: computeVisitExpiry(now)
    }
  });

  const visitorCount = await countActiveVisitors(homeId);
  return {
    ok: true as const,
    visit: serializeVisit(refreshed),
    visitorCount
  };
}

export async function leaveSpaceHomeVisit(
  userId: string,
  homeId: string,
  visitIdRaw: unknown
) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }
  const visitId = String(visitIdRaw || "").trim();
  if (!isUuid(visitId)) {
    return { ok: false as const, error: "방문 세션 ID가 필요합니다.", code: "VISIT_ID_REQUIRED", status: 400 as const };
  }

  const visit = await prisma.spaceHomeVisit.findUnique({ where: { id: visitId } });
  if (!visit || visit.homeId !== homeId) {
    return { ok: false as const, error: "방문 세션을 찾을 수 없습니다.", code: "VISIT_NOT_FOUND", status: 404 as const };
  }
  if (visit.visitorUserId !== userId) {
    return { ok: false as const, error: "본인 세션만 종료할 수 있습니다.", code: "VISIT_FORBIDDEN", status: 403 as const };
  }

  if (visit.status !== "active") {
    return {
      ok: true as const,
      alreadyEnded: true,
      visit: serializeVisit(visit),
      visitorCount: await countActiveVisitors(homeId)
    };
  }

  const now = new Date();
  const ended = await prisma.spaceHomeVisit.update({
    where: { id: visit.id },
    data: { status: "ended", leftAt: now }
  });

  return {
    ok: true as const,
    alreadyEnded: false,
    visit: serializeVisit(ended),
    visitorCount: await countActiveVisitors(homeId)
  };
}

export async function listSpaceHomeVisitors(userId: string, homeId: string) {
  if (!isUuid(homeId)) {
    return { ok: false as const, error: "잘못된 HOME ID입니다.", code: "HOME_INVALID_ID", status: 400 as const };
  }

  await expireStaleSpaceHomeVisits();

  const home = await prisma.spaceHome.findUnique({ where: { id: homeId } });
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

  const rows = await prisma.spaceHomeVisit.findMany({
    where: { homeId, status: "active" },
    orderBy: { joinedAt: "asc" },
    select: {
      id: true,
      visitorUserId: true,
      joinedAt: true,
      lastHeartbeatAt: true,
      expiresAt: true,
      clientSurface: true,
      visitorUser: { select: { id: true, legalName: true, publicHandle: true } }
    }
  });

  return {
    ok: true as const,
    isOwner: access.isOwner,
    visitorCount: rows.length,
    visitorCap: resolveHomeVisitorCap(home.visitorCap),
    visitors: rows.map((r) => ({
      visitId: r.id,
      userId: r.visitorUserId,
      displayName: r.visitorUser.legalName || r.visitorUser.publicHandle || "회원",
      publicHandle: r.visitorUser.publicHandle,
      isOwner: r.visitorUserId === home.ownerUserId,
      joinedAt: r.joinedAt.toISOString(),
      lastHeartbeatAt: r.lastHeartbeatAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      clientSurface: r.clientSurface
    }))
  };
}
