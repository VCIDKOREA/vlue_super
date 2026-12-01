/**
 * 공식계정 관리 — 가입·사업자/대표자 인증, DCC·쇼케이스·띠배너·직원·조직알림.
 * 결제 UI / 프론트 화면과 분리된 백엔드 SoT.
 */
import { prisma } from "../../db/client.js";
import { normalizeToE164KR } from "../../lib/phoneE164.js";
import {
  classifyOfficialAccountNumber,
  OFFICIAL_ACCOUNT_MONTHLY_KRW,
  OFFICIAL_ADMIN_ROUTE_PATHS,
  OFFICIAL_ADMIN_SURFACES,
  OFFICIAL_ACCOUNT_PURPOSE_KO,
  OFFICIAL_ACCOUNT_SIGNUP_CTA_KEY,
  OFFICIAL_BILLING_POLICY,
  OFFICIAL_COMPANY_NAME_LOCKED_AFTER_BIZ_VERIFY,
  OFFICIAL_REP_AUTH_RULE,
  OFFICIAL_STAFF_BRANDING_POLICY,
  OFFICIAL_TEMPLATE_CONSTRAINTS,
  PERSONAL_DCC_PURPOSE_KO,
  type OfficialAdminSurface
} from "@vlue/shared";
import {
  validateOfficialDccFieldRows,
  validateOfficialPublicDirectory,
  type OfficialDccFieldRow,
  type OfficialPublicDirectoryEntry,
  OFFICIAL_DCC_CATALOG,
  OFFICIAL_PUBLIC_DIRECTORY_ROLES
} from "@vlue/shared";
import type { Prisma } from "@prisma/client";

type OfficialAccountStatus =
  | "draft"
  | "pending_biz_verify"
  | "pending_rep_phone_auth"
  | "active"
  | "suspended"
  | "comp_approved";

type OfficialAccountStaffRole = "OWNER" | "ADMIN" | "STAFF";

type OfficialAccountNumberKind =
  | "mobile_010"
  | "voip_070"
  | "tollfree_080"
  | "area_landline"
  | "national_8digit"
  | "rep_other";

function normalizeBizNo(raw: string): string {
  return String(raw || "").replace(/\D/g, "");
}

function normalizeName(s: string): string {
  return String(s || "")
    .replace(/\s+/g, "")
    .trim()
    .toLowerCase();
}

export function getOfficialAccountPolicyManifest() {
  return {
    purposeKo: OFFICIAL_ACCOUNT_PURPOSE_KO,
    personalDccPurposeKo: PERSONAL_DCC_PURPOSE_KO,
    signupCtaKey: OFFICIAL_ACCOUNT_SIGNUP_CTA_KEY,
    adminSurfaces: OFFICIAL_ADMIN_SURFACES,
    adminRoutes: OFFICIAL_ADMIN_ROUTE_PATHS,
    companyNameLockedAfterBizVerify: OFFICIAL_COMPANY_NAME_LOCKED_AFTER_BIZ_VERIFY,
    repAuthRule: OFFICIAL_REP_AUTH_RULE,
    templateConstraints: OFFICIAL_TEMPLATE_CONSTRAINTS,
    staffBranding: OFFICIAL_STAFF_BRANDING_POLICY,
    billing: OFFICIAL_BILLING_POLICY,
    dccCatalog: OFFICIAL_DCC_CATALOG,
    publicDirectoryRoles: OFFICIAL_PUBLIC_DIRECTORY_ROLES
  };
}

async function assertAccountManager(accountId: string, userId: string) {
  const account = await prisma.officialAccount.findUnique({
    where: { id: accountId },
    include: {
      staff: { where: { userId, leftAt: null }, take: 1 }
    }
  });
  if (!account) throw new Error("공식계정을 찾을 수 없습니다.");
  const isOwner = account.ownerUserId === userId;
  const staffRole = account.staff[0]?.role;
  if (!isOwner && staffRole !== "OWNER" && staffRole !== "ADMIN") {
    throw new Error("공식계정 관리 권한이 없습니다.");
  }
  return account;
}

/** 앱 「공식계정 가입하기」 → 웹 관리 진입용 draft 생성 */
export async function startOfficialAccountSignup(input: {
  ownerUserId: string;
  businessRegistrationNo: string;
  proposedCompanyName: string;
  representativeNameOnBizReg: string;
  surface?: OfficialAdminSurface;
}) {
  const bizNo = normalizeBizNo(input.businessRegistrationNo);
  if (bizNo.length < 10) throw new Error("사업자등록번호가 올바르지 않습니다.");
  const companyName = String(input.proposedCompanyName || "").trim();
  if (!companyName) throw new Error("상호명을 입력해 주세요.");
  const repName = String(input.representativeNameOnBizReg || "").trim();
  if (!repName) throw new Error("사업자등록증상 대표자명을 입력해 주세요.");

  const existing = await prisma.officialAccount.findUnique({
    where: { businessRegistrationNo: bizNo }
  });
  if (existing && existing.ownerUserId !== input.ownerUserId) {
    throw new Error("이미 등록된 사업자번호입니다.");
  }

  const data = {
    ownerUserId: input.ownerUserId,
    businessRegistrationNo: bizNo,
    companyNameLocked: companyName,
    representativeNameOnBizReg: repName,
    status: "pending_biz_verify" as OfficialAccountStatus,
    monthlyAmountKrw: OFFICIAL_ACCOUNT_MONTHLY_KRW,
    dccFieldsJson: [
      {
        key: "company_name",
        body: companyName,
        sortOrder: 1,
        enabled: true
      }
    ] as unknown as Prisma.InputJsonValue
  };

  const account = existing
    ? await prisma.officialAccount.update({
        where: { id: existing.id },
        data: {
          ...data,
          // 미인증 상태에서만 상호 초안 갱신 허용
          ...(existing.bizVerifiedAt
            ? {
                companyNameLocked: existing.companyNameLocked,
                dccFieldsJson: existing.dccFieldsJson as Prisma.InputJsonValue
              }
            : {})
        }
      })
    : await prisma.officialAccount.create({ data });

  if (!existing) {
    await prisma.officialAccountStaff.create({
      data: {
        officialAccountId: account.id,
        userId: input.ownerUserId,
        role: "OWNER",
        companyBrandingApplied: true
      }
    });
  }

  const surface = input.surface === "mobile_web" ? "mobile_web" : "pc_web";
  return {
    account,
    adminPath:
      surface === "mobile_web"
        ? OFFICIAL_ADMIN_ROUTE_PATHS.mobile
        : OFFICIAL_ADMIN_ROUTE_PATHS.pc,
    surface
  };
}

/**
 * 사업자번호 인증 완료 처리.
 * NTS 등 외부 검증은 호출측에서 선행 후 이 함수로 확정.
 * 상호명은 이후 수정 불가.
 */
export async function completeOfficialBizVerify(input: {
  accountId: string;
  actorUserId: string;
  verifiedCompanyName: string;
  representativeNameOnBizReg: string;
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  const lockedName = String(input.verifiedCompanyName || account.companyNameLocked).trim();
  if (!lockedName) throw new Error("인증된 상호명이 없습니다.");

  const fields = Array.isArray(account.dccFieldsJson)
    ? (account.dccFieldsJson as OfficialDccFieldRow[])
    : [];
  const nextFields = fields.some((f) => f.key === "company_name")
    ? fields.map((f) =>
        f.key === "company_name" ? { ...f, body: lockedName, enabled: true } : f
      )
    : [
        { key: "company_name" as const, body: lockedName, sortOrder: 1, enabled: true },
        ...fields
      ];

  return prisma.officialAccount.update({
    where: { id: account.id },
    data: {
      companyNameLocked: lockedName,
      companyNameLockedAt: new Date(),
      bizVerifiedAt: new Date(),
      representativeNameOnBizReg: String(
        input.representativeNameOnBizReg || account.representativeNameOnBizReg
      ).trim(),
      status: "pending_rep_phone_auth",
      dccFieldsJson: nextFields as unknown as Prisma.InputJsonValue
    }
  });
}

/**
 * 대표자 휴대폰 본인인증 — 사업자등록증상 대표자명과 PASS 실명 일치 필수.
 */
export async function completeOfficialRepPhoneAuth(input: {
  accountId: string;
  actorUserId: string;
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  if (!account.bizVerifiedAt) {
    throw new Error("사업자번호 인증을 먼저 완료해 주세요.");
  }

  const user = await prisma.user.findUnique({
    where: { id: input.actorUserId },
    select: {
      id: true,
      legalName: true,
      identityVerified: true,
      phoneE164: true
    }
  });
  if (!user?.identityVerified || !user.legalName) {
    throw new Error("휴대폰 본인인증(PASS)이 완료된 계정으로 진행해 주세요.");
  }
  if (
    normalizeName(user.legalName) !== normalizeName(account.representativeNameOnBizReg)
  ) {
    throw new Error(
      "본인인증 실명이 사업자등록증상 대표자명과 일치하지 않습니다."
    );
  }

  return prisma.officialAccount.update({
    where: { id: account.id },
    data: {
      repPhoneAuthUserId: user.id,
      repPhoneAuthAt: new Date(),
      repPhoneAuthLegalName: user.legalName,
      status: "active"
    }
  });
}

export async function getOfficialAccountForAdmin(accountId: string, userId: string) {
  await assertAccountManager(accountId, userId);
  return prisma.officialAccount.findUnique({
    where: { id: accountId },
    include: {
      numbers: { orderBy: { createdAt: "asc" } },
      staff: { where: { leftAt: null }, orderBy: { joinedAt: "asc" } }
    }
  });
}

export async function listMyOfficialAccounts(userId: string) {
  const owned = await prisma.officialAccount.findMany({
    where: { ownerUserId: userId },
    orderBy: { updatedAt: "desc" }
  });
  const staffed = await prisma.officialAccountStaff.findMany({
    where: { userId, leftAt: null },
    include: { officialAccount: true }
  });
  const map = new Map(owned.map((a) => [a.id, a]));
  for (const s of staffed) {
    if (!map.has(s.officialAccountId)) map.set(s.officialAccountId, s.officialAccount);
  }
  return [...map.values()];
}

export async function upsertOfficialDccFields(input: {
  accountId: string;
  actorUserId: string;
  rows: OfficialDccFieldRow[];
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  if (!account.bizVerifiedAt && OFFICIAL_COMPANY_NAME_LOCKED_AFTER_BIZ_VERIFY) {
    // 인증 전이라도 상호 초안은 유지 — 검증은 locked 이름 기준
  }
  const validated = validateOfficialDccFieldRows(input.rows, {
    lockedCompanyName: account.companyNameLocked
  });
  if (!validated.ok) {
    throw new Error(validated.issues.map((i) => i.message).join(" / "));
  }
  return prisma.officialAccount.update({
    where: { id: account.id },
    data: { dccFieldsJson: validated.rows as unknown as Prisma.InputJsonValue }
  });
}

export async function upsertOfficialPublicDirectory(input: {
  accountId: string;
  actorUserId: string;
  entries: OfficialPublicDirectoryEntry[];
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  const validated = validateOfficialPublicDirectory(input.entries);
  if (!validated.ok) throw new Error(validated.message);
  return prisma.officialAccount.update({
    where: { id: account.id },
    data: { publicDirectoryJson: validated.entries as unknown as Prisma.InputJsonValue }
  });
}

export async function upsertOfficialShowcase(input: {
  accountId: string;
  actorUserId: string;
  showcaseStyleJson: Record<string, unknown>;
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  // 템플릿 셸 유지 — 클라이언트가 VLUE 기본 레이아웃 키를 보존하도록 메타 플래그 강제
  const style = {
    ...input.showcaseStyleJson,
    __vlueTemplateShell: true,
    __preventStripBannerCrop: true
  };
  return prisma.officialAccount.update({
    where: { id: account.id },
    data: { showcaseStyleJson: style as Prisma.InputJsonValue }
  });
}

export async function upsertOfficialStripBanner(input: {
  accountId: string;
  actorUserId: string;
  stripBannerJson: Record<string, unknown>;
  logoUrl?: string | null;
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  return prisma.officialAccount.update({
    where: { id: account.id },
    data: {
      stripBannerJson: input.stripBannerJson as Prisma.InputJsonValue,
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {})
    }
  });
}

function accountHasLandlineOrRep(kinds: OfficialAccountNumberKind[]): boolean {
  return kinds.some((k) =>
    ["voip_070", "tollfree_080", "area_landline", "national_8digit", "rep_other"].includes(k)
  );
}

export async function addOfficialAccountNumber(input: {
  accountId: string;
  actorUserId: string;
  rawPhone: string;
  label?: string;
  isPrimary?: boolean;
}) {
  const account = await assertAccountManager(input.accountId, input.actorUserId);
  const existing = await prisma.officialAccountNumber.findMany({
    where: { officialAccountId: account.id, enabled: true },
    select: { kind: true }
  });
  const hasLandlineOrRep = accountHasLandlineOrRep(existing.map((n) => n.kind));
  const classified = classifyOfficialAccountNumber(input.rawPhone, { hasLandlineOrRep });
  if (!classified.ok || !classified.kind) {
    throw new Error(
      classified.reason === "mobile_010_only_when_no_landline_or_rep"
        ? "대표번호·유선이 이미 등록된 경우 010은 공식 번호로 추가할 수 없습니다."
        : "허용되지 않는 번호 체계입니다. (070/080/지역번호/8자리 대표번호, 또는 대표번호 없을 때 010)"
    );
  }
  const e164 = normalizeToE164KR(classified.digits);
  if (!e164) throw new Error("전화번호를 정규화할 수 없습니다.");

  return prisma.officialAccountNumber.upsert({
    where: { phoneE164: e164 },
    create: {
      officialAccountId: account.id,
      phoneE164: e164,
      phoneDigits: classified.digits,
      kind: classified.kind as OfficialAccountNumberKind,
      label: input.label ? String(input.label).trim() : null,
      isPrimary: Boolean(input.isPrimary),
      enabled: true
    },
    update: {
      officialAccountId: account.id,
      phoneDigits: classified.digits,
      kind: classified.kind as OfficialAccountNumberKind,
      label: input.label ? String(input.label).trim() : null,
      isPrimary: Boolean(input.isPrimary),
      enabled: true
    }
  });
}

export async function removeOfficialAccountNumber(input: {
  accountId: string;
  actorUserId: string;
  numberId: string;
}) {
  await assertAccountManager(input.accountId, input.actorUserId);
  const row = await prisma.officialAccountNumber.findFirst({
    where: { id: input.numberId, officialAccountId: input.accountId }
  });
  if (!row) throw new Error("등록 번호를 찾을 수 없습니다.");
  return prisma.officialAccountNumber.update({
    where: { id: row.id },
    data: { enabled: false }
  });
}

/** 직원 등록 — 회사 띠배너·로고 통일 적용 */
export async function addOfficialAccountStaff(input: {
  accountId: string;
  actorUserId: string;
  memberUserId: string;
  role?: OfficialAccountStaffRole;
}) {
  await assertAccountManager(input.accountId, input.actorUserId);
  const role = input.role || "STAFF";
  const existing = await prisma.officialAccountStaff.findUnique({
    where: {
      officialAccountId_userId: {
        officialAccountId: input.accountId,
        userId: input.memberUserId
      }
    }
  });
  if (existing && !existing.leftAt) {
    return prisma.officialAccountStaff.update({
      where: { id: existing.id },
      data: {
        role,
        companyBrandingApplied: OFFICIAL_STAFF_BRANDING_POLICY.applyCompanyStripBannerOnJoin,
        leftAt: null,
        brandingRevokedAt: null,
        joinedAt: new Date()
      }
    });
  }
  if (existing) {
    return prisma.officialAccountStaff.update({
      where: { id: existing.id },
      data: {
        role,
        companyBrandingApplied: true,
        leftAt: null,
        brandingRevokedAt: null,
        joinedAt: new Date()
      }
    });
  }
  return prisma.officialAccountStaff.create({
    data: {
      officialAccountId: input.accountId,
      userId: input.memberUserId,
      role,
      companyBrandingApplied: true
    }
  });
}

/** 소속 해제 — 통일 배너·로고·공식 연동 권한 회수 */
export async function leaveOfficialAccountStaff(input: {
  accountId: string;
  actorUserId: string;
  memberUserId: string;
}) {
  await assertAccountManager(input.accountId, input.actorUserId);
  const row = await prisma.officialAccountStaff.findUnique({
    where: {
      officialAccountId_userId: {
        officialAccountId: input.accountId,
        userId: input.memberUserId
      }
    }
  });
  if (!row || row.leftAt) throw new Error("활성 조직원을 찾을 수 없습니다.");
  if (row.role === "OWNER") throw new Error("대표(OWNER)는 소속 해제할 수 없습니다.");

  return prisma.officialAccountStaff.update({
    where: { id: row.id },
    data: {
      leftAt: new Date(),
      companyBrandingApplied: false,
      brandingRevokedAt: OFFICIAL_STAFF_BRANDING_POLICY.revokeOnLeave ? new Date() : null
    }
  });
}

export async function sendOfficialAccountNotification(input: {
  accountId: string;
  actorUserId: string;
  title: string;
  body: string;
  metaJson?: Record<string, unknown>;
}) {
  await assertAccountManager(input.accountId, input.actorUserId);
  const title = String(input.title || "").trim();
  const body = String(input.body || "").trim();
  if (!title || !body) throw new Error("알림 제목과 본문이 필요합니다.");

  const activeStaff = await prisma.officialAccountStaff.findMany({
    where: { officialAccountId: input.accountId, leftAt: null },
    select: { userId: true }
  });

  return prisma.officialAccountNotification.create({
    data: {
      officialAccountId: input.accountId,
      sentByUserId: input.actorUserId,
      title,
      body,
      recipientCount: activeStaff.length,
      metaJson: (input.metaJson || {
        recipientUserIds: activeStaff.map((s) => s.userId)
      }) as Prisma.InputJsonValue
    }
  });
}

export async function listOfficialAccountNotifications(input: {
  accountId: string;
  actorUserId: string;
  limit?: number;
}) {
  await assertAccountManager(input.accountId, input.actorUserId);
  return prisma.officialAccountNotification.findMany({
    where: { officialAccountId: input.accountId },
    orderBy: { sentAt: "desc" },
    take: Math.min(Math.max(input.limit || 50, 1), 200)
  });
}

export async function setOfficialAccountAdminComp(input: {
  accountId: string;
  approved: boolean;
}) {
  return prisma.officialAccount.update({
    where: { id: input.accountId },
    data: {
      adminCompApproved: input.approved,
      monthlyAmountKrw: input.approved ? 0 : OFFICIAL_ACCOUNT_MONTHLY_KRW,
      status: input.approved ? "comp_approved" : "active"
    }
  });
}
