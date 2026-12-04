-- Family seat billing + guard invites (no proration)
ALTER TABLE "user_subscriptions"
  ADD COLUMN IF NOT EXISTS "active_family_seat_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "scheduled_family_seat_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "next_billing_amount_krw" INTEGER;

ALTER TABLE "family_protection_settings"
  ADD COLUMN IF NOT EXISTS "active_family_slots" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "scheduled_family_slots" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "next_billing_amount_krw" INTEGER;

CREATE TABLE IF NOT EXISTS "family_guard_invites" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "guardian_user_id" UUID NOT NULL,
  "token" VARCHAR(64) NOT NULL,
  "invitee_name" VARCHAR(80) NOT NULL,
  "invitee_phone_e164" VARCHAR(20) NOT NULL,
  "is_vlue_member" BOOLEAN NOT NULL DEFAULT false,
  "member_user_id" UUID,
  "web_push_endpoint" TEXT,
  "web_push_keys_json" JSONB,
  "accepted_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "family_guard_invites_token_key" ON "family_guard_invites"("token");
CREATE INDEX IF NOT EXISTS "family_guard_invites_guardian_created_idx"
  ON "family_guard_invites"("guardian_user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "family_guard_invites_phone_idx"
  ON "family_guard_invites"("invitee_phone_e164");
