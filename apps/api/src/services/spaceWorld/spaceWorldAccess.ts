import type { SpaceHomeVisibility } from "@prisma/client";
import { prisma } from "../../db/client.js";

/**
 * 친구 = FriendRequest status=accepted (양방향).
 * follow/contacts 주소록과 동일시하지 않음.
 */
export async function areAcceptedFriends(userA: string, userB: string): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  const row = await prisma.friendRequest.findFirst({
    where: {
      status: "accepted",
      OR: [
        { fromUserId: userA, toUserId: userB },
        { fromUserId: userB, toUserId: userA }
      ]
    },
    select: { id: true }
  });
  return Boolean(row);
}

export type HomeAccessDenied = {
  ok: false;
  error: string;
  code: "HOME_NOT_FOUND" | "HOME_FORBIDDEN" | "HOME_PRIVATE" | "HOME_FRIENDS_ONLY";
  status: 404 | 403;
};

export type HomeAccessOk = {
  ok: true;
  isOwner: boolean;
};

/**
 * HOME 조회 권한 — 서버에서 visibility + 친구 관계 판정.
 * 클라이언트 전달 userId만으로 허용하지 않음.
 */
export async function canViewSpaceHome(params: {
  viewerUserId: string;
  ownerUserId: string;
  visibility: SpaceHomeVisibility;
}): Promise<HomeAccessOk | HomeAccessDenied> {
  const { viewerUserId, ownerUserId, visibility } = params;
  if (viewerUserId === ownerUserId) {
    return { ok: true, isOwner: true };
  }

  if (visibility === "private") {
    return {
      ok: false,
      error: "비공개 HOME입니다.",
      code: "HOME_PRIVATE",
      status: 403
    };
  }

  if (visibility === "friends") {
    const friends = await areAcceptedFriends(viewerUserId, ownerUserId);
    if (!friends) {
      return {
        ok: false,
        error: "친구에게만 공개된 HOME입니다.",
        code: "HOME_FRIENDS_ONLY",
        status: 403
      };
    }
    return { ok: true, isOwner: false };
  }

  // public — 인증된 회원이면 조회 가능
  return { ok: true, isOwner: false };
}

export function canEditSpaceHome(viewerUserId: string, ownerUserId: string): boolean {
  return viewerUserId === ownerUserId;
}
