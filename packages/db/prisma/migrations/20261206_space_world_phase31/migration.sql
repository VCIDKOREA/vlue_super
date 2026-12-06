-- SPACE WORLD / SPACE HOME Phase 3-1

-- Enums
DO $$ BEGIN
  CREATE TYPE "SpaceOnboardingStep" AS ENUM ('need_region', 'need_character', 'need_home', 'ready');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SpaceHomeVisibility" AS ENUM ('public', 'friends', 'private');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SpaceHomeTvMode" AS ENUM ('off', 'vod', 'live');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SpaceHomeVisitStatus" AS ENUM ('active', 'ended', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SpaceWorldStoreListingStatus" AS ENUM ('draft', 'published', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SpaceSecurityDisclosureStatus" AS ENUM (
    'not_submitted', 'self_reported', 'under_review', 'verified', 'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "space_world_regions" (
  "code" VARCHAR(32) PRIMARY KEY,
  "label_ko" VARCHAR(80) NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "space_world_profiles" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "logical_region_code" VARCHAR(32),
  "character_json" JSONB,
  "character_gender_locked_at" TIMESTAMPTZ(6),
  "onboarding_step" "SpaceOnboardingStep" NOT NULL DEFAULT 'need_region',
  "onboarding_completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "space_world_profiles_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_world_profiles_logical_region_code_fkey"
    FOREIGN KEY ("logical_region_code") REFERENCES "space_world_regions"("code") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "space_world_profiles_user_id_key"
  ON "space_world_profiles"("user_id");
CREATE INDEX IF NOT EXISTS "space_world_profiles_logical_region_code_idx"
  ON "space_world_profiles"("logical_region_code");
CREATE INDEX IF NOT EXISTS "space_world_profiles_onboarding_step_idx"
  ON "space_world_profiles"("onboarding_step");

CREATE TABLE IF NOT EXISTS "space_homes" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" UUID NOT NULL,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "theme_id" VARCHAR(64) NOT NULL DEFAULT 'basic_v1',
  "room_layout_json" JSONB,
  "visibility" "SpaceHomeVisibility" NOT NULL DEFAULT 'private',
  "bgm_ref_json" JSONB,
  "notice_text" TEXT,
  "notice_updated_at" TIMESTAMPTZ(6),
  "tv_mode" "SpaceHomeTvMode" NOT NULL DEFAULT 'off',
  "tv_meta_json" JSONB,
  "logical_region_code" VARCHAR(32),
  "visitor_cap" INTEGER,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "space_homes_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_homes_logical_region_code_fkey"
    FOREIGN KEY ("logical_region_code") REFERENCES "space_world_regions"("code") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_homes_owner_user_id_idx" ON "space_homes"("owner_user_id");
CREATE INDEX IF NOT EXISTS "space_homes_visibility_idx" ON "space_homes"("visibility");
CREATE INDEX IF NOT EXISTS "space_homes_logical_region_code_idx" ON "space_homes"("logical_region_code");

-- 회원당 기본 HOME 유일성 (부분 유니크)
CREATE UNIQUE INDEX IF NOT EXISTS "space_homes_one_default_per_owner"
  ON "space_homes"("owner_user_id")
  WHERE "is_default" = true;

CREATE TABLE IF NOT EXISTS "space_home_interior_items" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "home_id" UUID NOT NULL,
  "item_key" VARCHAR(80) NOT NULL,
  "label_ko" VARCHAR(120) NOT NULL,
  "category" VARCHAR(40) NOT NULL DEFAULT 'furniture',
  "transform_json" JSONB,
  "info_json" JSONB,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "space_home_interior_items_home_id_fkey"
    FOREIGN KEY ("home_id") REFERENCES "space_homes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_home_interior_items_home_sort_idx"
  ON "space_home_interior_items"("home_id", "sort_order");

CREATE TABLE IF NOT EXISTS "space_home_guestbooks" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "home_id" UUID NOT NULL,
  "author_user_id" UUID NOT NULL,
  "body" VARCHAR(1000) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "deleted_at" TIMESTAMPTZ(6),
  "deleted_by" UUID,
  CONSTRAINT "space_home_guestbooks_home_id_fkey"
    FOREIGN KEY ("home_id") REFERENCES "space_homes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_home_guestbooks_author_user_id_fkey"
    FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_home_guestbooks_home_created_idx"
  ON "space_home_guestbooks"("home_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "space_home_guestbooks_author_idx"
  ON "space_home_guestbooks"("author_user_id");

CREATE TABLE IF NOT EXISTS "space_home_chat_messages" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "home_id" UUID NOT NULL,
  "sender_user_id" UUID NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "space_home_chat_messages_home_id_fkey"
    FOREIGN KEY ("home_id") REFERENCES "space_homes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_home_chat_messages_sender_user_id_fkey"
    FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_home_chat_messages_home_created_idx"
  ON "space_home_chat_messages"("home_id", "created_at");
CREATE INDEX IF NOT EXISTS "space_home_chat_messages_sender_idx"
  ON "space_home_chat_messages"("sender_user_id");

CREATE TABLE IF NOT EXISTS "space_home_visits" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "home_id" UUID NOT NULL,
  "visitor_user_id" UUID NOT NULL,
  "status" "SpaceHomeVisitStatus" NOT NULL DEFAULT 'active',
  "client_surface" VARCHAR(32),
  "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "last_heartbeat_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "left_at" TIMESTAMPTZ(6),
  CONSTRAINT "space_home_visits_home_id_fkey"
    FOREIGN KEY ("home_id") REFERENCES "space_homes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_home_visits_visitor_user_id_fkey"
    FOREIGN KEY ("visitor_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_home_visits_home_status_idx"
  ON "space_home_visits"("home_id", "status");
CREATE INDEX IF NOT EXISTS "space_home_visits_visitor_status_idx"
  ON "space_home_visits"("visitor_user_id", "status");
CREATE INDEX IF NOT EXISTS "space_home_visits_expires_at_idx"
  ON "space_home_visits"("expires_at");

CREATE TABLE IF NOT EXISTS "space_home_broadcast_sessions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "home_id" UUID NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "source_url" VARCHAR(1000),
  "external_meta" JSONB,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "ended_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "space_home_broadcast_sessions_home_id_fkey"
    FOREIGN KEY ("home_id") REFERENCES "space_homes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_home_broadcast_sessions_home_started_idx"
  ON "space_home_broadcast_sessions"("home_id", "started_at" DESC);

CREATE TABLE IF NOT EXISTS "space_world_stores" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" UUID NOT NULL,
  "official_account_id" UUID,
  "store_profile_id" UUID,
  "display_name" VARCHAR(160) NOT NULL,
  "intro_text" TEXT,
  "logical_region_code" VARCHAR(32),
  "listing_status" "SpaceWorldStoreListingStatus" NOT NULL DEFAULT 'draft',
  "security_json" JSONB,
  "security_disclosure_status" "SpaceSecurityDisclosureStatus" NOT NULL DEFAULT 'not_submitted',
  "security_reviewed_at" TIMESTAMPTZ(6),
  "security_review_note" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "space_world_stores_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "space_world_stores_logical_region_code_fkey"
    FOREIGN KEY ("logical_region_code") REFERENCES "space_world_regions"("code") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "space_world_stores_owner_idx" ON "space_world_stores"("owner_user_id");
CREATE INDEX IF NOT EXISTS "space_world_stores_region_idx" ON "space_world_stores"("logical_region_code");
CREATE INDEX IF NOT EXISTS "space_world_stores_listing_idx" ON "space_world_stores"("listing_status");
CREATE INDEX IF NOT EXISTS "space_world_stores_official_account_idx" ON "space_world_stores"("official_account_id");
CREATE INDEX IF NOT EXISTS "space_world_stores_store_profile_idx" ON "space_world_stores"("store_profile_id");

-- 초기 기본 지역 1개
INSERT INTO "space_world_regions" ("code", "label_ko", "sort_order", "enabled", "created_at", "updated_at")
VALUES ('korea_central_v1', '대한민국 중앙', 0, true, NOW(), NOW())
ON CONFLICT ("code") DO NOTHING;
