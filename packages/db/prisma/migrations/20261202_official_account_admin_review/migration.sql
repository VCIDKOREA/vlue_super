-- Official account: VLUÉ admin review gate + applicant/org evidence fields

ALTER TYPE "OfficialAccountStatus" ADD VALUE IF NOT EXISTS 'pending_admin_review';
ALTER TYPE "OfficialAccountStatus" ADD VALUE IF NOT EXISTS 'rejected';

DO $$ BEGIN
  CREATE TYPE "OfficialApplicantRole" AS ENUM ('REPRESENTATIVE', 'DELEGATE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "OfficialOrgType" AS ENUM ('BUSINESS', 'INSTITUTION', 'ASSOCIATION');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "official_accounts"
  ADD COLUMN IF NOT EXISTS "org_type" "OfficialOrgType" NOT NULL DEFAULT 'BUSINESS',
  ADD COLUMN IF NOT EXISTS "applicant_role" "OfficialApplicantRole" NOT NULL DEFAULT 'REPRESENTATIVE',
  ADD COLUMN IF NOT EXISTS "delegation_proof_url" TEXT,
  ADD COLUMN IF NOT EXISTS "delegation_proof_note" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "admin_review_submitted_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "admin_reviewed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "admin_reject_reason" VARCHAR(500);
