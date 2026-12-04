import { prisma } from "../../db/client.js";
import { sendFcmToRawTokens } from "../fcmNotificationService.js";

/** 보호자 그룹의 비회원 웹 푸시 구독자에게 SOS·위급 알림 발송 */
export async function pushFamilyGuardWebPushForGuardian(
  guardianUserId: string,
  title: string,
  body: string,
  dataPayload?: Record<string, unknown>
): Promise<{ sent: number }> {
  const rows = await prisma.$queryRawUnsafe<Array<{ web_push_endpoint: string | null }>>(
    `
      SELECT web_push_endpoint
      FROM family_guard_invites
      WHERE guardian_user_id = $1::uuid
        AND web_push_endpoint IS NOT NULL
        AND expires_at > NOW()
    `,
    guardianUserId
  );
  const tokens = rows
    .map((r) => String(r.web_push_endpoint || "").trim())
    .filter(Boolean);
  if (!tokens.length) return { sent: 0 };
  const result = await sendFcmToRawTokens(tokens, title, body, {
    ...dataPayload,
    type: "vlue-family-guard-sos",
    channel: "family_guard_web"
  });
  return { sent: result.sent };
}

export async function getFamilyGuardInviteByToken(token: string) {
  const t = String(token || "").trim();
  if (!t) return null;
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: string;
      guardian_user_id: string;
      invitee_name: string;
      invitee_phone_e164: string;
      web_push_endpoint: string | null;
      accepted_at: Date | null;
      expires_at: Date;
    }>
  >(
    `
      SELECT id, guardian_user_id, invitee_name, invitee_phone_e164,
             web_push_endpoint, accepted_at, expires_at
      FROM family_guard_invites
      WHERE token = $1
      LIMIT 1
    `,
    t
  );
  return rows[0] || null;
}

export async function saveFamilyGuardWebPush(
  token: string,
  endpoint: string,
  keysJson: Record<string, unknown>
) {
  const invite = await getFamilyGuardInviteByToken(token);
  if (!invite) {
    throw Object.assign(new Error("초대를 찾을 수 없습니다."), { code: "GUARD_INVITE_NOT_FOUND" });
  }
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    throw Object.assign(new Error("만료된 보호 링크입니다."), { code: "GUARD_INVITE_EXPIRED" });
  }
  await prisma.$executeRawUnsafe(
    `
      UPDATE family_guard_invites
      SET web_push_endpoint = $2,
          web_push_keys_json = $3::jsonb,
          accepted_at = COALESCE(accepted_at, NOW()),
          updated_at = NOW()
      WHERE token = $1
    `,
    token,
    String(endpoint || "").slice(0, 2048),
    JSON.stringify(keysJson || {})
  );
  return { ok: true as const };
}
