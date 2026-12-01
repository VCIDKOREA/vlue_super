-- Official Account domain (company mini-homepage + staff) — separate from personal DCC

CREATE TYPE "OfficialAccountStatus" AS ENUM (
  'draft',
  'pending_biz_verify',
  'pending_rep_phone_auth',
  'active',
  'suspended',
  'comp_approved'
);

CREATE TYPE "OfficialAccountStaffRole" AS ENUM ('OWNER', 'ADMIN', 'STAFF');

CREATE TYPE "OfficialAccountNumberKind" AS ENUM (
  'mobile_010',
  'voip_070',
  'tollfree_080',
  'area_landline',
  'national_8digit',
  'rep_other'
);

CREATE TABLE "official_accounts" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "business_registration_no" VARCHAR(20) NOT NULL,
  "company_name_locked" VARCHAR(200) NOT NULL,
  "company_name_locked_at" TIMESTAMPTZ(6),
  "biz_verified_at" TIMESTAMPTZ(6),
  "representative_name_on_biz_reg" VARCHAR(120) NOT NULL,
  "rep_phone_auth_user_id" UUID,
  "rep_phone_auth_at" TIMESTAMPTZ(6),
  "rep_phone_auth_legal_name" VARCHAR(120),
  "status" "OfficialAccountStatus" NOT NULL DEFAULT 'draft',
  "dcc_fields_json" JSONB,
  "public_directory_json" JSONB,
  "showcase_style_json" JSONB,
  "strip_banner_json" JSONB,
  "logo_url" TEXT,
  "linked_b2b_enterprise_id" UUID,
  "admin_comp_approved" BOOLEAN NOT NULL DEFAULT false,
  "monthly_amount_krw" INTEGER NOT NULL DEFAULT 14100,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "official_accounts_business_registration_no_key"
  ON "official_accounts"("business_registration_no");
CREATE INDEX "official_accounts_owner_user_id_idx" ON "official_accounts"("owner_user_id");
CREATE INDEX "official_accounts_status_idx" ON "official_accounts"("status");

CREATE TABLE "official_account_numbers" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "official_account_id" UUID NOT NULL REFERENCES "official_accounts"("id") ON DELETE CASCADE,
  "phone_e164" VARCHAR(24) NOT NULL,
  "phone_digits" VARCHAR(24) NOT NULL,
  "kind" "OfficialAccountNumberKind" NOT NULL,
  "label" VARCHAR(80),
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "official_account_numbers_phone_e164_key"
  ON "official_account_numbers"("phone_e164");
CREATE INDEX "official_account_numbers_official_account_id_idx"
  ON "official_account_numbers"("official_account_id");
CREATE INDEX "official_account_numbers_phone_digits_idx"
  ON "official_account_numbers"("phone_digits");

CREATE TABLE "official_account_staff" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "official_account_id" UUID NOT NULL REFERENCES "official_accounts"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" "OfficialAccountStaffRole" NOT NULL DEFAULT 'STAFF',
  "company_branding_applied" BOOLEAN NOT NULL DEFAULT true,
  "left_at" TIMESTAMPTZ(6),
  "branding_revoked_at" TIMESTAMPTZ(6),
  "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "official_account_staff_official_account_id_user_id_key"
  ON "official_account_staff"("official_account_id", "user_id");
CREATE INDEX "official_account_staff_user_id_idx" ON "official_account_staff"("user_id");
CREATE INDEX "official_account_staff_account_left_idx"
  ON "official_account_staff"("official_account_id", "left_at");

CREATE TABLE "official_account_notifications" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "official_account_id" UUID NOT NULL REFERENCES "official_accounts"("id") ON DELETE CASCADE,
  "sent_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" VARCHAR(200) NOT NULL,
  "body" TEXT NOT NULL,
  "recipient_count" INTEGER NOT NULL DEFAULT 0,
  "meta_json" JSONB,
  "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "official_account_notifications_account_sent_idx"
  ON "official_account_notifications"("official_account_id", "sent_at");
CREATE INDEX "official_account_notifications_sent_by_idx"
  ON "official_account_notifications"("sent_by_user_id");
