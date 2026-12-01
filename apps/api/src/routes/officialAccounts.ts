/**
 * 공식계정 API 골격
 * — PC웹/모바일웹 관리페이지가 동일 엔드포인트를 사용 (surface 쿼리만 구분).
 * 결제 UI·화면 컴포넌트는 다음 단계.
 */
import { Hono } from "hono";
import { requireUserHeader } from "../middleware/cardGate.js";
import { requireAdminConsoleBearer } from "../middleware/adminConsoleGate.js";
import {
  addOfficialAccountNumber,
  addOfficialAccountStaff,
  completeOfficialBizVerify,
  completeOfficialRepPhoneAuth,
  getOfficialAccountForAdmin,
  getOfficialAccountPolicyManifest,
  leaveOfficialAccountStaff,
  listMyOfficialAccounts,
  listOfficialAccountNotifications,
  removeOfficialAccountNumber,
  listPendingOfficialAccountReviews,
  reviewOfficialAccountApplication,
  sendOfficialAccountNotification,
  setOfficialAccountAdminComp,
  startOfficialAccountSignup,
  submitOfficialApplicationForReview,
  upsertOfficialDccFields,
  upsertOfficialPublicDirectory,
  upsertOfficialShowcase,
  upsertOfficialStripBanner
} from "../services/officialAccount/officialAccountService.js";
import {
  resolveOfficialAccountReviewUx,
  type OfficialApplicantRole,
  type OfficialOrgType
} from "@vlue/shared";
import {
  buildOfficialAccountLookupBody,
  resolveOfficialAccountLookup
} from "../services/officialAccount/officialAccountMatchService.js";
import type { OfficialAdminSurface } from "@vlue/shared";
import type { OfficialDccFieldRow, OfficialPublicDirectoryEntry } from "@vlue/shared";
type OfficialAccountStaffRole = "OWNER" | "ADMIN" | "STAFF";

type Vars = { vlueUserId: string; adminConsoleUser?: { id: string } };

export const officialAccountRoutes = new Hono<{ Variables: Vars }>();

/** GET /api/official-accounts/policy — 공개 정책 매니페스트 */
officialAccountRoutes.get("/policy", (c) => {
  return c.json({ ok: true, policy: getOfficialAccountPolicyManifest() });
});

/** GET /api/official-accounts/lookup?number= — 조회/착신 매칭 */
officialAccountRoutes.get("/lookup", async (c) => {
  const number = String(c.req.query("number") || "");
  const contextRaw = String(c.req.query("context") || "lookup");
  const context =
    contextRaw === "call_overlay_caller_identity" ||
    contextRaw === "inbound_to_official_number"
      ? contextRaw
      : "lookup";
  const match = await resolveOfficialAccountLookup(number, { context });
  if (!match) return c.json({ ok: true, matched: false });
  return c.json({ ok: true, ...buildOfficialAccountLookupBody(match) });
});

officialAccountRoutes.use("*", requireUserHeader);

function parseSurface(v: unknown): OfficialAdminSurface {
  return v === "mobile_web" ? "mobile_web" : "pc_web";
}

/** GET /api/official-accounts/mine */
officialAccountRoutes.get("/mine", async (c) => {
  const userId = c.get("vlueUserId");
  const accounts = await listMyOfficialAccounts(userId);
  return c.json({
    ok: true,
    accounts: accounts.map((a) => ({
      ...a,
      reviewUx: resolveOfficialAccountReviewUx(a.status)
    })),
    surfaces: getOfficialAccountPolicyManifest().adminSurfaces,
    adminRoutes: getOfficialAccountPolicyManifest().adminRoutes
  });
});

/** POST /api/official-accounts/signup — 「공식계정 신청하기」 */
officialAccountRoutes.post("/signup", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    businessRegistrationNo?: string;
    proposedCompanyName?: string;
    representativeNameOnBizReg?: string;
    surface?: OfficialAdminSurface;
    orgType?: OfficialOrgType;
    applicantRole?: OfficialApplicantRole;
    delegationProofUrl?: string | null;
    delegationProofNote?: string | null;
  };
  try {
    const result = await startOfficialAccountSignup({
      ownerUserId: userId,
      businessRegistrationNo: String(body.businessRegistrationNo || ""),
      proposedCompanyName: String(body.proposedCompanyName || ""),
      representativeNameOnBizReg: String(body.representativeNameOnBizReg || ""),
      surface: parseSurface(body.surface),
      orgType: body.orgType,
      applicantRole: body.applicantRole,
      delegationProofUrl: body.delegationProofUrl,
      delegationProofNote: body.delegationProofNote
    });
    return c.json({
      ok: true,
      reviewUx: resolveOfficialAccountReviewUx(result.account.status),
      ...result
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "신청 시작 실패" }, 400);
  }
});

/** GET /api/official-accounts/:id */
officialAccountRoutes.get("/:id", async (c) => {
  const userId = c.get("vlueUserId");
  try {
    const account = await getOfficialAccountForAdmin(c.req.param("id"), userId);
    return c.json({
      ok: true,
      account,
      reviewUx: resolveOfficialAccountReviewUx(account?.status),
      surface: parseSurface(c.req.query("surface"))
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "조회 실패" }, 403);
  }
});

/** POST /api/official-accounts/:id/biz-verify */
officialAccountRoutes.post("/:id/biz-verify", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    verifiedCompanyName?: string;
    representativeNameOnBizReg?: string;
  };
  try {
    const account = await completeOfficialBizVerify({
      accountId: c.req.param("id"),
      actorUserId: userId,
      verifiedCompanyName: String(body.verifiedCompanyName || ""),
      representativeNameOnBizReg: String(body.representativeNameOnBizReg || "")
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "사업자 인증 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/rep-phone-auth */
officialAccountRoutes.post("/:id/rep-phone-auth", async (c) => {
  const userId = c.get("vlueUserId");
  try {
    const account = await completeOfficialRepPhoneAuth({
      accountId: c.req.param("id"),
      actorUserId: userId
    });
    return c.json({
      ok: true,
      account,
      reviewUx: resolveOfficialAccountReviewUx(account.status)
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "대표자 인증 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/submit-review — 신청서 제출 → 관리자 승인 대기 */
officialAccountRoutes.post("/:id/submit-review", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    delegationProofUrl?: string | null;
    delegationProofNote?: string | null;
    orgType?: OfficialOrgType;
    applicantRole?: OfficialApplicantRole;
  };
  try {
    const account = await submitOfficialApplicationForReview({
      accountId: c.req.param("id"),
      actorUserId: userId,
      delegationProofUrl: body.delegationProofUrl,
      delegationProofNote: body.delegationProofNote,
      orgType: body.orgType,
      applicantRole: body.applicantRole
    });
    return c.json({
      ok: true,
      account,
      reviewUx: resolveOfficialAccountReviewUx(account.status)
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "신청서 제출 실패" }, 400);
  }
});

/** PUT /api/official-accounts/:id/dcc-fields */
officialAccountRoutes.put("/:id/dcc-fields", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as { rows?: OfficialDccFieldRow[] };
  try {
    const account = await upsertOfficialDccFields({
      accountId: c.req.param("id"),
      actorUserId: userId,
      rows: Array.isArray(body.rows) ? body.rows : []
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "DCC 저장 실패" }, 400);
  }
});

/** PUT /api/official-accounts/:id/public-directory */
officialAccountRoutes.put("/:id/public-directory", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    entries?: OfficialPublicDirectoryEntry[];
  };
  try {
    const account = await upsertOfficialPublicDirectory({
      accountId: c.req.param("id"),
      actorUserId: userId,
      entries: Array.isArray(body.entries) ? body.entries : []
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "공개목록 저장 실패" }, 400);
  }
});

/** PUT /api/official-accounts/:id/showcase */
officialAccountRoutes.put("/:id/showcase", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    showcaseStyleJson?: Record<string, unknown>;
  };
  try {
    const account = await upsertOfficialShowcase({
      accountId: c.req.param("id"),
      actorUserId: userId,
      showcaseStyleJson: body.showcaseStyleJson || {}
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "쇼케이스 저장 실패" }, 400);
  }
});

/** PUT /api/official-accounts/:id/strip-banner */
officialAccountRoutes.put("/:id/strip-banner", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    stripBannerJson?: Record<string, unknown>;
    logoUrl?: string | null;
  };
  try {
    const account = await upsertOfficialStripBanner({
      accountId: c.req.param("id"),
      actorUserId: userId,
      stripBannerJson: body.stripBannerJson || {},
      logoUrl: body.logoUrl
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "띠배너 저장 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/numbers */
officialAccountRoutes.post("/:id/numbers", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    rawPhone?: string;
    label?: string;
    isPrimary?: boolean;
  };
  try {
    const number = await addOfficialAccountNumber({
      accountId: c.req.param("id"),
      actorUserId: userId,
      rawPhone: String(body.rawPhone || ""),
      label: body.label,
      isPrimary: body.isPrimary
    });
    return c.json({ ok: true, number });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "번호 등록 실패" }, 400);
  }
});

/** DELETE /api/official-accounts/:id/numbers/:numberId */
officialAccountRoutes.delete("/:id/numbers/:numberId", async (c) => {
  const userId = c.get("vlueUserId");
  try {
    const number = await removeOfficialAccountNumber({
      accountId: c.req.param("id"),
      actorUserId: userId,
      numberId: c.req.param("numberId")
    });
    return c.json({ ok: true, number });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "번호 삭제 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/staff */
officialAccountRoutes.post("/:id/staff", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    memberUserId?: string;
    role?: OfficialAccountStaffRole;
  };
  try {
    const staff = await addOfficialAccountStaff({
      accountId: c.req.param("id"),
      actorUserId: userId,
      memberUserId: String(body.memberUserId || ""),
      role: body.role
    });
    return c.json({ ok: true, staff });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "직원 등록 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/staff/:memberUserId/leave */
officialAccountRoutes.post("/:id/staff/:memberUserId/leave", async (c) => {
  const userId = c.get("vlueUserId");
  try {
    const staff = await leaveOfficialAccountStaff({
      accountId: c.req.param("id"),
      actorUserId: userId,
      memberUserId: c.req.param("memberUserId")
    });
    return c.json({ ok: true, staff });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "소속 해제 실패" }, 400);
  }
});

/** POST /api/official-accounts/:id/notifications */
officialAccountRoutes.post("/:id/notifications", async (c) => {
  const userId = c.get("vlueUserId");
  const body = (await c.req.json().catch(() => ({}))) as {
    title?: string;
    body?: string;
    metaJson?: Record<string, unknown>;
  };
  try {
    const notification = await sendOfficialAccountNotification({
      accountId: c.req.param("id"),
      actorUserId: userId,
      title: String(body.title || ""),
      body: String(body.body || ""),
      metaJson: body.metaJson
    });
    return c.json({ ok: true, notification });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "알림 발송 실패" }, 400);
  }
});

/** GET /api/official-accounts/:id/notifications */
officialAccountRoutes.get("/:id/notifications", async (c) => {
  const userId = c.get("vlueUserId");
  try {
    const notifications = await listOfficialAccountNotifications({
      accountId: c.req.param("id"),
      actorUserId: userId,
      limit: Number(c.req.query("limit") || 50)
    });
    return c.json({ ok: true, notifications });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "알림 이력 조회 실패" }, 400);
  }
});

/** 관리자 — 무상 승인 · 신청 심사 */
export const officialAccountAdminRoutes = new Hono<{ Variables: Vars }>();
officialAccountAdminRoutes.use("*", requireAdminConsoleBearer);

/** GET /api/admin/console/official-accounts/pending */
officialAccountAdminRoutes.get("/pending", async (c) => {
  try {
    const items = await listPendingOfficialAccountReviews(
      Number(c.req.query("limit") || 80)
    );
    return c.json({
      ok: true,
      items: items.map((a) => ({
        ...a,
        reviewUx: resolveOfficialAccountReviewUx(a.status)
      }))
    });
  } catch (e) {
    return c.json(
      { error: e instanceof Error ? e.message : "공식계정 승인 대기 조회 실패" },
      500
    );
  }
});

officialAccountAdminRoutes.post("/:id/admin-comp", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { approved?: boolean };
  try {
    const account = await setOfficialAccountAdminComp({
      accountId: c.req.param("id"),
      approved: body.approved !== false
    });
    return c.json({ ok: true, account });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "무상 승인 실패" }, 400);
  }
});

/** POST /api/admin/console/official-accounts/:id/review — 신청 승인/반려 */
officialAccountAdminRoutes.post("/:id/review", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    decision?: "approve" | "reject";
    reason?: string | null;
  };
  const decision = body.decision === "reject" ? "reject" : "approve";
  try {
    const account = await reviewOfficialAccountApplication({
      accountId: c.req.param("id"),
      decision,
      reason: body.reason
    });
    return c.json({
      ok: true,
      account,
      reviewUx: resolveOfficialAccountReviewUx(account.status)
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "심사 처리 실패" }, 400);
  }
});
