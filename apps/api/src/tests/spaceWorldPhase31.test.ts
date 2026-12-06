import assert from "node:assert/strict";
import {
  assertAccountGenderBinding,
  assertGenderImmutable,
  getCharacterCatalog,
  mapAccountGenderToCharacter,
  validateCharacterJson
} from "../services/spaceWorld/characterCatalog.js";
import {
  computeOnboardingStep,
  computeVisitExpiry,
  isUuid
} from "../services/spaceWorld/spaceWorldService.js";
import {
  SPACE_CHARACTER_SCHEMA_VERSION,
  SPACE_VISIT_HEARTBEAT_TTL_MS,
  getSpaceHomeDefaultVisitorCap,
  resolveHomeVisitorCap
} from "../services/spaceWorld/spaceWorldPolicy.js";

// --- character validation ---
{
  const ok = validateCharacterJson({
    schema_version: SPACE_CHARACTER_SCHEMA_VERSION,
    gender: "m",
    hair: "hair_basic_short",
    outfit: "outfit_basic_casual"
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.gender, "m");
  }

  const badHair = validateCharacterJson({
    schema_version: 1,
    gender: "f",
    hair: "hacked_hair",
    outfit: "outfit_basic_casual"
  });
  assert.equal(badHair.ok, false);

  const badSchema = validateCharacterJson({
    schema_version: 99,
    gender: "n",
    hair: "hair_basic_medium",
    outfit: "outfit_basic_sport"
  });
  assert.equal(badSchema.ok, false);

  const unknownField = validateCharacterJson({
    schema_version: 1,
    gender: "m",
    hair: "hair_basic_short",
    outfit: "outfit_basic_casual",
    weapon: "sword"
  });
  assert.equal(unknownField.ok, false);

  const catalog = getCharacterCatalog();
  assert.ok(catalog.hair.length >= 1);
  assert.ok(catalog.outfits.length >= 1);
}

// --- gender lock ---
{
  const existing = {
    schema_version: 1 as const,
    gender: "f" as const,
    hair: "hair_basic_long" as const,
    outfit: "outfit_basic_smart" as const
  };
  const nextSame = { ...existing, hair: "hair_basic_short" as const };
  assert.equal(assertGenderImmutable(existing, nextSame), null);

  const nextDiff = { ...existing, gender: "m" as const };
  const locked = assertGenderImmutable(existing, nextDiff);
  assert.ok(locked);
  assert.equal(locked?.code, "CHARACTER_GENDER_LOCKED");
}

// --- account gender binding (Phase 3-2A) ---
{
  assert.equal(mapAccountGenderToCharacter("M"), "m");
  assert.equal(mapAccountGenderToCharacter("F"), "f");
  assert.equal(mapAccountGenderToCharacter(null), null);

  const draft = {
    schema_version: 1 as const,
    gender: "n" as const,
    hair: "hair_basic_short" as const,
    outfit: "outfit_basic_casual" as const
  };
  const bindErr = assertAccountGenderBinding("M", draft, false);
  assert.ok(bindErr);
  assert.equal(bindErr?.code, "CHARACTER_GENDER_ACCOUNT_BOUND");

  const okMale = assertAccountGenderBinding("M", { ...draft, gender: "m" }, false);
  assert.equal(okMale, null);

  const skipIfExists = assertAccountGenderBinding("M", draft, true);
  assert.equal(skipIfExists, null);
}

// --- onboarding state machine ---
{
  const r1 = computeOnboardingStep({
    logicalRegionCode: null,
    characterJson: null,
    hasDefaultHome: false
  });
  assert.equal(r1.step, "need_region");
  assert.equal(r1.nextAction, "select_region");

  const r2 = computeOnboardingStep({
    logicalRegionCode: "korea_central_v1",
    characterJson: null,
    hasDefaultHome: false
  });
  assert.equal(r2.step, "need_character");

  const char = {
    schema_version: 1,
    gender: "n",
    hair: "hair_basic_medium",
    outfit: "outfit_basic_sport"
  };
  const r3 = computeOnboardingStep({
    logicalRegionCode: "korea_central_v1",
    characterJson: char,
    hasDefaultHome: false
  });
  assert.equal(r3.step, "need_home");
  assert.equal(r3.nextAction, "ensure_home");

  const r4 = computeOnboardingStep({
    logicalRegionCode: "korea_central_v1",
    characterJson: char,
    hasDefaultHome: true
  });
  assert.equal(r4.step, "ready");
  assert.equal(r4.completed, true);
  assert.equal(r4.nextAction, "enter_world");
}

// --- visitor cap from env (not hardcoded-only) ---
{
  const prev = process.env.SPACE_HOME_DEFAULT_VISITOR_CAP;
  process.env.SPACE_HOME_DEFAULT_VISITOR_CAP = "12";
  assert.equal(getSpaceHomeDefaultVisitorCap(), 12);
  assert.equal(resolveHomeVisitorCap(null), 12);
  assert.equal(resolveHomeVisitorCap(8), 8);
  if (prev === undefined) delete process.env.SPACE_HOME_DEFAULT_VISITOR_CAP;
  else process.env.SPACE_HOME_DEFAULT_VISITOR_CAP = prev;
}

// --- visit expiry helper ---
{
  const now = new Date("2026-12-06T00:00:00.000Z");
  const exp = computeVisitExpiry(now);
  assert.equal(exp.getTime() - now.getTime(), SPACE_VISIT_HEARTBEAT_TTL_MS);
}

// --- uuid ---
{
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(isUuid("550e8400-e29b-41d4-a716-446655440000"), true);
}

console.log("spaceWorldPhase31.test.ts OK");
