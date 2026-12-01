-- 정식 출시 요금제: DCC 추가 / 공식 기관·기업 / 무상 승인 플래그
ALTER TABLE "user_subscriptions"
  ADD COLUMN IF NOT EXISTS "is_dcc_addon" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_official_org" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "admin_comp_approved" BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN "user_subscriptions"."is_dcc_addon" IS 'DCC 추가 옵션/추가결제 활성 (개인 유료 기간 연동)';
COMMENT ON COLUMN "user_subscriptions"."is_official_org" IS '공식 기관·기업 요금제(14,100원)';
COMMENT ON COLUMN "user_subscriptions"."admin_comp_approved" IS '지자체·복지기관 무상 지원 관리자 승인';
