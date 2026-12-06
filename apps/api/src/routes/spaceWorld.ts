import { Hono } from "hono";
import { requireUserHeader } from "../middleware/cardGate.js";
import {
  bootstrapSpaceWorld,
  ensureDefaultSpaceHome,
  getSpaceHome,
  getSpaceWorldStore,
  isUuid,
  patchSpaceHome,
  setSpaceWorldCharacter,
  setSpaceWorldRegion
} from "../services/spaceWorld/spaceWorldService.js";
import {
  heartbeatSpaceHomeVisit,
  joinSpaceHomeVisit,
  leaveSpaceHomeVisit,
  listSpaceHomeVisitors
} from "../services/spaceWorld/spaceWorldVisits.js";

export const spaceWorldRoutes = new Hono();

spaceWorldRoutes.use("*", requireUserHeader);

/** GET /api/space-world/bootstrap */
spaceWorldRoutes.get("/bootstrap", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const result = await bootstrapSpaceWorld(userId);
  return c.json(result);
});

/** PUT /api/space-world/region */
spaceWorldRoutes.put("/region", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { regionCode?: string; code?: string };
  const result = await setSpaceWorldRegion(userId, body.regionCode ?? body.code);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** PUT /api/space-world/character */
spaceWorldRoutes.put("/character", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = await c.req.json().catch(() => ({}));
  const character =
    body && typeof body === "object" && "character" in body
      ? (body as { character: unknown }).character
      : body;
  const result = await setSpaceWorldCharacter(userId, character);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** POST /api/space-world/homes/ensure-default */
spaceWorldRoutes.post("/homes/ensure-default", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const result = await ensureDefaultSpaceHome(userId);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** GET /api/space-world/homes/:id/visitors */
spaceWorldRoutes.get("/homes/:id/visitors", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const result = await listSpaceHomeVisitors(userId, c.req.param("id"));
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** POST /api/space-world/homes/:id/visits/heartbeat */
spaceWorldRoutes.post("/homes/:id/visits/heartbeat", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { visitId?: string };
  const result = await heartbeatSpaceHomeVisit(userId, c.req.param("id"), body.visitId);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** POST /api/space-world/homes/:id/visits */
spaceWorldRoutes.post("/homes/:id/visits", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { clientSurface?: string };
  const result = await joinSpaceHomeVisit(userId, c.req.param("id"), body.clientSurface);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** DELETE /api/space-world/homes/:id/visits */
spaceWorldRoutes.delete("/homes/:id/visits", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { visitId?: string };
  const result = await leaveSpaceHomeVisit(userId, c.req.param("id"), body.visitId);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** GET /api/space-world/homes/:id */
spaceWorldRoutes.get("/homes/:id", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const result = await getSpaceHome(userId, c.req.param("id"));
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** PATCH /api/space-world/homes/:id */
spaceWorldRoutes.patch("/homes/:id", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await patchSpaceHome(userId, c.req.param("id"), body);
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});

/** GET /api/space-world/stores/:id */
spaceWorldRoutes.get("/stores/:id", async (c) => {
  const userId = String(c.get("vlueUserId") || "");
  if (!isUuid(userId)) return c.json({ ok: false, error: "로그인 세션이 없습니다." }, 401);
  const result = await getSpaceWorldStore(userId, c.req.param("id"));
  if (!result.ok) return c.json(result, result.status);
  return c.json(result);
});
