import { Hono } from "hono";
import { handleFamilyProtectionRouteError } from "../lib/familyProtectionRouteError.js";
import { requireUserHeader } from "../middleware/cardGate.js";
import {
  acceptProtectionLink,
  createProtectionLink,
  listFamilyProtection,
  lookupFamilyInviteCandidates,
  parseFamilyRelation,
  recordWardDeviceSeen,
  recordWardHeartbeat,
  recordWardMissedCall,
  rejectProtectionLink,
  reportWardRiskySite,
  revokeProtectionLink,
  runMinorAdultProtectionExpiryChecks,
  runElderProtectionChecks,
  updateProtectionSettings
} from "../services/familyProtection/familyProtectionEngine.js";
import { recordWardCallEvent, reportWardRemoteControlApp } from "../services/familyProtection/familyProtectionElderEvents.js";
import {
  listBankConsentsForUser,
  recordChildBankTransaction,
  requestChildBankConsent,
  respondChildBankConsent
} from "../services/familyProtection/familyProtectionChildBank.js";
import { mapAgentPayloadToChildBankTransaction } from "../services/familyProtection/bankingAgentAdapter.js";
import { verifyOpenBankingWebhookSecret } from "../services/familyProtection/openbankingWebhookAuth.js";
import { getFamilyCircleOverview } from "../services/familyProtection/familyProtectionCircle.js";
import {
  getJoinedGroups,
  getMyOwnedGroup,
  purchaseExtraSlots,
  sendProtectionSos,
  setJoinedLocationSharing
} from "../services/familyProtection/protectionGroupService.js";
import {
  issueProtectionInvite,
  ProtectionInviteError,
  redeemElderInvite,
  redeemKidsInvite
} from "../services/familyProtection/protectionGroupInviteService.js";
import { GOVERNMENT_HOTLINES } from "../lib/governmentHotlines.js";
import { REMOTE_CONTROL_APPS } from "../lib/remoteControlApps.js";
import {
  activateFamilySeatsAfterPayment,
  createFamilyInvitesAfterSeats,
  previewFamilySeatPurchase,
  scheduleFamilySeats
} from "../services/familyProtection/familySeatBilling.js";

export const familyProtectionRoutes = new Hono();

/** 가족보호 슬롯 추가 — 잔여일 안내 미리보기 */
familyProtectionRoutes.post("/seats/preview", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { seatCount?: number };
    const preview = await previewFamilySeatPurchase(me, Number(body.seatCount) || 1);
    return c.json({ ok: true, preview });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/seats/preview", err);
  }
});

/** 즉시 결제 완료 후 슬롯 오픈 (클라이언트 PG 승인 후 호출) */
familyProtectionRoutes.post("/seats/activate", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as {
      seatCount?: number;
      paymentId?: string;
      drafts?: Array<{ name?: string; phone?: string }>;
    };
    const seats = await activateFamilySeatsAfterPayment(
      me,
      Number(body.seatCount) || 1,
      String(body.paymentId || "")
    );
    const drafts = Array.isArray(body.drafts)
      ? body.drafts.map((d) => ({ name: String(d.name || ""), phone: String(d.phone || "") }))
      : [];
    const invites =
      drafts.length > 0 ? await createFamilyInvitesAfterSeats(me, drafts) : { invites: [] };
    return c.json({ ok: true, seats, ...invites });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/seats/activate", err);
  }
});

/**
 * 멤버십 합산 결제(personal_*_with_family) 직후 —
 * 슬롯 보정 + 전화번호 초안을 회원대조/예비회원(FamilyGuardInvite)으로 저장.
 * (단건 family_addon 금액 검증과 분리)
 */
familyProtectionRoutes.post("/seats/bind-drafts", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as {
      seatCount?: number;
      drafts?: Array<{ name?: string; phone?: string }>;
    };
    const n = Math.max(0, Math.min(6, Math.floor(Number(body.seatCount) || 0)));
    const { getFamilyProtectionSlots } = await import(
      "../services/familyProtection/familyProtectionSlots.js"
    );
    const { upsertSeatCounts, createFamilyInvitesAfterSeats } = await import(
      "../services/familyProtection/familySeatBilling.js"
    );
    const current = await getFamilyProtectionSlots(me);
    const need = Math.max(0, n - Number(current.activeFamilySlots || 0));
    let seats = current;
    if (need > 0) {
      await upsertSeatCounts(me, { activeDelta: need });
      seats = await getFamilyProtectionSlots(me);
    }
    const drafts = Array.isArray(body.drafts)
      ? body.drafts.map((d) => ({ name: String(d.name || ""), phone: String(d.phone || "") }))
      : [];
    const invites =
      drafts.length > 0 ? await createFamilyInvitesAfterSeats(me, drafts) : { invites: [] };
    return c.json({ ok: true, seats, ...invites });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/seats/bind-drafts", err);
  }
});

/** 비회원 보호 링크 조회 (공개) */
familyProtectionRoutes.get("/guard/:token", async (c) => {
  try {
    const { getFamilyGuardInviteByToken } = await import(
      "../services/familyProtection/familyGuardWebPush.js"
    );
    const token = String(c.req.param("token") || "").trim();
    const row = await getFamilyGuardInviteByToken(token);
    if (!row) return c.json({ error: "초대를 찾을 수 없습니다." }, 404);
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return c.json({ error: "만료된 보호 링크입니다." }, 410);
    }
    return c.json({
      ok: true,
      invite: {
        inviteeName: row.invitee_name,
        expiresAt: row.expires_at,
        webPushReady: Boolean(row.web_push_endpoint),
        acceptedAt: row.accepted_at
      }
    });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/guard/:token", err);
  }
});

/** 비회원 웹 푸시 구독 저장 (공개) */
familyProtectionRoutes.post("/guard/:token/web-push", async (c) => {
  try {
    const { saveFamilyGuardWebPush } = await import(
      "../services/familyProtection/familyGuardWebPush.js"
    );
    const token = String(c.req.param("token") || "").trim();
    const body = (await c.req.json().catch(() => ({}))) as {
      endpoint?: string;
      keys?: Record<string, unknown>;
    };
    const endpoint = String(body.endpoint || "").trim();
    if (!endpoint) return c.json({ error: "endpoint가 필요합니다." }, 400);
    await saveFamilyGuardWebPush(token, endpoint, body.keys || {});
    return c.json({ ok: true });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/guard/:token/web-push", err);
  }
});

/** 다음 결제일 예약 추가 */
familyProtectionRoutes.post("/seats/schedule", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { seatCount?: number };
    const seats = await scheduleFamilySeats(me, Number(body.seatCount) || 1);
    return c.json({ ok: true, seats });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/seats/schedule", err);
  }
});

familyProtectionRoutes.get("/lookup", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const q = String(c.req.query("q") || c.req.query("query") || "").trim();
    const result = await lookupFamilyInviteCandidates(me, q);
    if ("error" in result && result.error) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/lookup", err);
  }
});

familyProtectionRoutes.get("/links", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    return c.json(await listFamilyProtection(me));
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/links", err);
  }
});

familyProtectionRoutes.patch("/settings", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await updateProtectionSettings(me, body);
    return c.json(result);
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/settings", err);
  }
});

async function handleFamilyInvite(c: import("hono").Context) {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as {
    wardHandle?: string;
    wardRole?: string;
    familyRelation?: string;
    guardianImpUid?: string;
  };
  const familyRelation = parseFamilyRelation(body.familyRelation || body.wardRole);
  const result = await createProtectionLink(
    me,
    String(body.wardHandle || ""),
    familyRelation,
    body.guardianImpUid
  );
  if ("error" in result && result.error) {
    return c.json({ error: result.error, code: result.code ?? "FAMILY_INVITE_FAILED" }, 400);
  }
  return c.json(result);
}

familyProtectionRoutes.post("/links", requireUserHeader, async (c) => {
  try {
    return await handleFamilyInvite(c);
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/links", err);
  }
});

familyProtectionRoutes.post("/links/:linkId/accept", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const linkId = String(c.req.param("linkId") || "");
  if (!linkId) return c.json({ error: "linkId 필요" }, 400);
  const result = await acceptProtectionLink(me, linkId);
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

familyProtectionRoutes.post("/links/:linkId/reject", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const linkId = String(c.req.param("linkId") || "");
  if (!linkId) return c.json({ error: "linkId 필요" }, 400);
  const result = await rejectProtectionLink(me, linkId);
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

familyProtectionRoutes.post("/invites", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { guardianConsent?: boolean };
    const issued = await issueProtectionInvite(me, body.guardianConsent === true);
    return c.json(issued);
  } catch (err) {
    if (err instanceof ProtectionInviteError) {
      return c.json({ error: err.message, code: err.code }, err.statusCode as 400);
    }
    return handleFamilyProtectionRouteError(c, "/invites", err);
  }
});

familyProtectionRoutes.post("/invites/kids", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { inviteCode?: string; nickname?: string };
    const created = await redeemKidsInvite(
      { inviteCode: String(body.inviteCode || ""), nickname: String(body.nickname || "") },
      c.req
    );
    return c.json(created);
  } catch (err) {
    if (err instanceof ProtectionInviteError) {
      return c.json({ error: err.message, code: err.code }, err.statusCode as 400);
    }
    return handleFamilyProtectionRouteError(c, "/invites/kids", err);
  }
});

familyProtectionRoutes.post("/invites/elder", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { inviteCode?: string; termsAccepted?: boolean };
    const joined = await redeemElderInvite(me, String(body.inviteCode || ""), body.termsAccepted === true);
    return c.json(joined);
  } catch (err) {
    if (err instanceof ProtectionInviteError) {
      return c.json({ error: err.message, code: err.code }, err.statusCode as 400);
    }
    return handleFamilyProtectionRouteError(c, "/invites/elder", err);
  }
});

familyProtectionRoutes.patch("/location-sharing", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: boolean };
    return c.json(await setJoinedLocationSharing(me, body.enabled !== false));
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/location-sharing", err);
  }
});

familyProtectionRoutes.post("/slots", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const body = (await c.req.json().catch(() => ({}))) as { count?: number };
    const result = await purchaseExtraSlots(me, Number(body.count || 1));
    if ("error" in result && result.error) return c.json(result, 400);
    return c.json(result);
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/slots", err);
  }
});

familyProtectionRoutes.post("/sos", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    const result = await sendProtectionSos(me);
    if (!result.ok) return c.json(result, 400);
    return c.json(result);
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/sos", err);
  }
});

familyProtectionRoutes.get("/owned-group", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    return c.json({ group: await getMyOwnedGroup(me) });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/owned-group", err);
  }
});

familyProtectionRoutes.get("/joined-groups", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    return c.json({ groups: await getJoinedGroups(me) });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/joined-groups", err);
  }
});

familyProtectionRoutes.get("/circle", requireUserHeader, async (c) => {
  try {
    const me = c.get("vlueUserId") as string;
    return c.json(await getFamilyCircleOverview(me));
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/circle", err);
  }
});

familyProtectionRoutes.post("/links/:linkId/revoke", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const linkId = String(c.req.param("linkId") || "");
  if (!linkId) return c.json({ error: "linkId 필요" }, 400);
  const result = await revokeProtectionLink(me, linkId);
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

/** 앱 실행·포그라운드 복귀 시 1회 (주기 하트비트 없음) */
familyProtectionRoutes.post("/presence/heartbeat", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  return c.json(await recordWardHeartbeat(me));
});

/**
 * 안드로이드 백그라운드 센싱 — Screen On / UsageStats / 타앱 사용
 * VLUE 미접속이어도 기기 실사용이면 lastDeviceSeenAt 갱신 (골든타임 A모드)
 */
familyProtectionRoutes.post("/presence/device-seen", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as {
    source?: string;
    packageName?: string;
  };
  return c.json(
    await recordWardDeviceSeen(me, {
      source: body.source,
      packageName: body.packageName
    })
  );
});

/** 노부모 기기 — 부재중 전화 1건 (네이티브 통화앱 연동) */
familyProtectionRoutes.post("/presence/missed-call", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  return c.json(await recordWardMissedCall(me));
});

familyProtectionRoutes.post("/ward/risky-site", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as { url?: string; referrer?: string };
  if (!body.url?.trim()) return c.json({ error: "url 필요" }, 400);
  return c.json(await reportWardRiskySite(me, body.url.trim(), body.referrer));
});

/** 네이티브 셸·웹훅 통화 알림 (alias) */
function normalizeCallEventBody(body: {
  phone?: string;
  durationSec?: number;
  direction?: string;
  peerIsVlueMember?: boolean;
  peerInContacts?: boolean;
  phoneKind?: string;
}): {
  phone?: string;
  durationSec?: number;
  direction?: "out" | "in";
  peerIsVlueMember?: boolean;
  peerInContacts?: boolean;
  phoneKind?: string;
} {
  const direction = body.direction === "out" || body.direction === "in" ? body.direction : undefined;
  const peerInContacts =
    typeof body.peerInContacts === "boolean"
      ? body.peerInContacts
      : undefined;
  const phoneKind =
    body.phoneKind === "mobile" ||
    body.phoneKind === "representative" ||
    body.phoneKind === "landline"
      ? body.phoneKind
      : undefined;
  return {
    phone: body.phone,
    durationSec: body.durationSec,
    direction,
    peerIsVlueMember: body.peerIsVlueMember,
    peerInContacts,
    phoneKind
  };
}

familyProtectionRoutes.post("/alert/call", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = normalizeCallEventBody(
    (await c.req.json().catch(() => ({}))) as {
      phone?: string;
      durationSec?: number;
      direction?: string;
      peerIsVlueMember?: boolean;
      peerInContacts?: boolean;
      phoneKind?: string;
    }
  );
  try {
    const result = await recordWardCallEvent(me, body);
    return c.json({ ...result, isAccountAgreed: undefined });
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/alert/call", err);
  }
});

/** 노부모 — 통화 종료 (네이티브 CallLog) · 정부기관 번호 자동 분류 */
familyProtectionRoutes.post("/ward/call-event", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = normalizeCallEventBody(
    (await c.req.json().catch(() => ({}))) as {
      phone?: string;
      durationSec?: number;
      direction?: string;
      peerIsVlueMember?: boolean;
      peerInContacts?: boolean;
      phoneKind?: string;
    }
  );
  try {
    return c.json(await recordWardCallEvent(me, body));
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/ward/call-event", err);
  }
});

/** 노부모 — 원격제어 앱 (TeamViewer 등) */
familyProtectionRoutes.post("/ward/remote-app", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as { packageId?: string; appLabel?: string };
  const raw = body.packageId || body.appLabel || "";
  if (!raw.trim()) return c.json({ error: "packageId 또는 appLabel 필요" }, 400);
  try {
    return c.json(await reportWardRemoteControlApp(me, raw.trim()));
  } catch (err) {
    return handleFamilyProtectionRouteError(c, "/ward/remote-app", err);
  }
});

familyProtectionRoutes.get("/catalog/government-hotlines", async (c) => {
  return c.json({ hotlines: GOVERNMENT_HOTLINES });
});

familyProtectionRoutes.get("/catalog/remote-control-apps", async (c) => {
  return c.json({ apps: REMOTE_CONTROL_APPS });
});

familyProtectionRoutes.post("/links/:linkId/bank-consent/request", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as {
    accountLabel?: string;
    bankCode?: string;
    accountMasked?: string;
  };
  const result = await requestChildBankConsent(me, String(c.req.param("linkId") || ""), body);
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

familyProtectionRoutes.post("/links/:linkId/bank-consent/respond", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as { accept?: boolean };
  const result = await respondChildBankConsent(me, String(c.req.param("linkId") || ""), Boolean(body.accept));
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

familyProtectionRoutes.post("/ward/bank-transaction", requireUserHeader, async (c) => {
  const me = c.get("vlueUserId") as string;
  const body = (await c.req.json().catch(() => ({}))) as {
    amountKrw?: number;
    direction?: string;
    counterpartyName?: string;
    counterpartyMasked?: string;
    isUnknownPayee?: boolean;
    source?: string;
    requireConsent?: boolean;
  };
  const result = await recordChildBankTransaction(me, {
    amountKrw: Number(body.amountKrw) || 0,
    direction: body.direction === "in" ? "in" : "out",
    counterpartyName: body.counterpartyName,
    counterpartyMasked: body.counterpartyMasked,
    isUnknownPayee: body.isUnknownPayee,
    source: body.source || "app",
    requireConsent: body.requireConsent !== false
  });
  if ("error" in result && result.error) return c.json({ error: result.error }, 400);
  return c.json(result);
});

/** 오픈뱅킹 웹훅 (3단계) — 시크릿 검증 → 어댑터 매핑 → 동의·임계치·화이트리스트 가드 */
familyProtectionRoutes.post("/webhook/openbanking/transaction", async (c) => {
  const auth = verifyOpenBankingWebhookSecret(c.req.header("X-OpenBanking-Webhook-Secret"));
  if (!auth.ok) {
    return c.json({ error: auth.error, code: auth.code }, auth.status);
  }

  const rawBody = await c.req.json().catch(() => null);
  const mapped = mapAgentPayloadToChildBankTransaction(rawBody);
  if (!mapped.ok) {
    return c.json({ error: mapped.error, code: "OPENBANKING_PAYLOAD_INVALID" }, 400);
  }

  const { tx, vendor } = mapped;
  const result = await recordChildBankTransaction(tx.wardUserId, {
    ...tx,
    source: "openbanking",
    requireConsent: true
  });

  if ("error" in result && result.error) {
    return c.json({ error: result.error, code: "OPENBANKING_RECORD_FAILED" }, 400);
  }

  return c.json({
    ...result,
    agentVendor: vendor,
    externalTransactionId: tx.externalTransactionId ?? null
  });
});

familyProtectionRoutes.post("/cron/check-elder", async (c) => {
  const secret = c.req.header("X-Family-Cron-Secret") || "";
  const expected = process.env.FAMILY_CRON_SECRET || "";
  if (expected && secret !== expected) {
    return c.json({ error: "unauthorized" }, 401);
  }
  return c.json(await runElderProtectionChecks());
});

familyProtectionRoutes.post("/cron/check-minor-adult-expiry", async (c) => {
  const secret = c.req.header("X-Family-Cron-Secret") || "";
  const expected = process.env.FAMILY_CRON_SECRET || "";
  if (expected && secret !== expected) {
    return c.json({ error: "unauthorized" }, 401);
  }
  return c.json(await runMinorAdultProtectionExpiryChecks());
});
