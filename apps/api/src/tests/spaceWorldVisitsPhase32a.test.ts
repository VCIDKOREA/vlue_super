import assert from "node:assert/strict";
import { computeVisitExpiry, isUuid } from "../services/spaceWorld/spaceWorldService.js";
import {
  getSpaceHomeDefaultVisitorCap,
  resolveHomeVisitorCap,
  SPACE_VISIT_HEARTBEAT_TTL_MS
} from "../services/spaceWorld/spaceWorldPolicy.js";

// visit TTL helper
{
  const t0 = new Date("2026-12-06T01:00:00.000Z");
  const exp = computeVisitExpiry(t0);
  assert.equal(exp.getTime() - t0.getTime(), SPACE_VISIT_HEARTBEAT_TTL_MS);
  assert.ok(SPACE_VISIT_HEARTBEAT_TTL_MS > 30_000);
}

// visitor cap from env — not a hardcoded-only 30 in call sites
{
  const prev = process.env.SPACE_HOME_DEFAULT_VISITOR_CAP;
  process.env.SPACE_HOME_DEFAULT_VISITOR_CAP = "5";
  assert.equal(getSpaceHomeDefaultVisitorCap(), 5);
  assert.equal(resolveHomeVisitorCap(undefined), 5);
  assert.equal(resolveHomeVisitorCap(3), 3);
  if (prev === undefined) delete process.env.SPACE_HOME_DEFAULT_VISITOR_CAP;
  else process.env.SPACE_HOME_DEFAULT_VISITOR_CAP = prev;
}

// uuid gate for visit routes
{
  assert.equal(isUuid(""), false);
  assert.equal(isUuid("550e8400-e29b-41d4-a716-446655440000"), true);
}

console.log("spaceWorldVisitsPhase32a.test.ts OK");
