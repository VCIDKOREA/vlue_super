/**
 * 공식계정(Official Account) SoT
 * — 개인 DCC와 분리된 「불특정 다수 검색·접점용 회사 미니홈페이지 + 조직원 관리」 도메인.
 * UI/결제 화면과 무관한 정책·검증 상수.
 */

import {
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  resolveOfficialStripBanner,
  type StripBannerCallContext,
  type StripBannerResolveResult
} from "../membership/vlueLaunchPricingPolicy.js";

/** 개인 DCC와 구분되는 제품 목적 */
export const OFFICIAL_ACCOUNT_PURPOSE_KO =
  "불특정 다수 검색·접점 시 회사를 대표하는 미니홈페이지 역할 및 조직원 관리";

export const PERSONAL_DCC_PURPOSE_KO =
  "개인의 명함·연락처·프로필 전달 (VLUÉ 지정 순서·목록 틀 내 항목만 입력)";

export const OFFICIAL_ACCOUNT_MONTHLY_KRW = PRICE_OFFICIAL_ORG_MONTHLY_KRW;

/** 웹 관리페이지 화면 유형 — 라우트/클라이언트가 동일 API를 사용 */
export type OfficialAdminSurface = "pc_web" | "mobile_web";

export const OFFICIAL_ADMIN_SURFACES: readonly OfficialAdminSurface[] = [
  "pc_web",
  "mobile_web"
] as const;

/** 앱 회원가입 → 웹 관리페이지 진입 경로 키 */
export const OFFICIAL_ACCOUNT_SIGNUP_CTA_KEY = "official_account_signup";

export const OFFICIAL_ADMIN_ROUTE_PATHS = {
  /** PC웹 전용 콘솔 (일반 www 홈 셸과 완전 분리) */
  pc: "/official-console",
  /** 모바일웹 전용 콘솔 */
  mobile: "/m/official-console",
  /** 레거시 경로 — 전용 콘솔로 리다이렉트 */
  legacyPc: "/official/admin",
  legacyMobile: "/m/official/admin",
  /** API 프리픽스 */
  api: "/api/official-accounts"
} as const;

export type OfficialAccountStatus =
  | "draft"
  | "pending_biz_verify"
  | "pending_rep_phone_auth"
  | "pending_admin_review"
  | "active"
  | "suspended"
  | "comp_approved"
  | "rejected";

/** UX·라우팅용 상위 심사 상태 */
export type OfficialAccountReviewUxStatus = "DRAFT" | "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED";

export type OfficialApplicantRole = "REPRESENTATIVE" | "DELEGATE";
export type OfficialOrgType = "BUSINESS" | "INSTITUTION" | "ASSOCIATION";

export const OFFICIAL_ORG_TYPE_LABELS_KO: Record<OfficialOrgType, string> = {
  BUSINESS: "사업자",
  INSTITUTION: "기관",
  ASSOCIATION: "단체"
};

export const OFFICIAL_APPLICANT_ROLE_LABELS_KO: Record<OfficialApplicantRole, string> = {
  REPRESENTATIVE: "대표자 본인",
  DELEGATE: "담당자(위임)"
};

/**
 * 사업자·기관·단체 인증 기준 SoT
 * — 증빙 확인 후 상호/기관/단체명 고정
 * — 대표자명 = PASS 실명 일치
 * — 담당자 신청 시 재직/위임 증빙 + 관리자 승인 필수
 */
export const OFFICIAL_APPLICATION_VERIFY_POLICY = {
  lockNameAfterEvidenceVerify: true,
  representativePassNameMustMatchBizReg: true,
  delegateRequiresEmploymentOrDelegationProof: true,
  requiresVlueAdminApprovalBeforeActive: true,
  snsLoginForbidden: true
} as const;

export function resolveOfficialAccountReviewUx(
  status: string | null | undefined
): OfficialAccountReviewUxStatus {
  const s = String(status || "");
  if (s === "rejected") return "REJECTED";
  if (s === "suspended") return "SUSPENDED";
  if (s === "active" || s === "comp_approved") return "ACTIVE";
  if (s === "pending_admin_review") return "PENDING";
  return "DRAFT";
}

export function isOfficialAccountFullyActive(status: string | null | undefined): boolean {
  return resolveOfficialAccountReviewUx(status) === "ACTIVE";
}

export type OfficialAccountStaffRole = "OWNER" | "ADMIN" | "STAFF";

export type OfficialAccountNumberKind =
  | "mobile_010"
  | "voip_070"
  | "tollfree_080"
  | "area_landline"
  | "national_8digit"
  | "rep_other";

/** 사업자번호 인증 후 상호명 불변 */
export const OFFICIAL_COMPANY_NAME_LOCKED_AFTER_BIZ_VERIFY = true;

/**
 * 본인/대표자 인증 기준:
 * 사업자등록증상 대표자 이름과 일치하는 휴대폰(PASS) 본인인증
 */
export const OFFICIAL_REP_AUTH_RULE = {
  matchRepresentativeNameOnBizReg: true,
  requirePassPhoneIdentity: true
} as const;

/** VLUÉ 기본 템플릿 — 레이아웃/띠배너 잘림 방지 규격 */
export const OFFICIAL_TEMPLATE_CONSTRAINTS = {
  keepVlueLayoutShell: true,
  preventStripBannerCrop: true,
  adminMayConfigureInnerFields: true,
  adminMayConfigureStripBanner: true
} as const;

export type OfficialNumberValidationResult = {
  ok: boolean;
  kind?: OfficialAccountNumberKind;
  reason?: string;
  digits: string;
};

function toLocalDigits(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("82") && d.length >= 10) {
    const rest = d.slice(2);
    return rest.startsWith("0") ? rest : `0${rest}`;
  }
  if (!d.startsWith("0") && d.length >= 8 && d.length <= 11) return `0${d}`;
  return d;
}

/**
 * 허용 번호: 070 / 080 / 지역번호 / 8자리 대표번호.
 * 대표번호가 없는 조직은 010 휴대폰도 등록 허용(hasLandlineOrRep=false).
 */
export function classifyOfficialAccountNumber(
  raw: string,
  opts?: { hasLandlineOrRep?: boolean }
): OfficialNumberValidationResult {
  const digits = toLocalDigits(raw);
  if (!digits) return { ok: false, digits: "", reason: "empty" };

  if (/^070\d{7,8}$/.test(digits)) {
    return { ok: true, kind: "voip_070", digits };
  }
  if (/^080\d{7,8}$/.test(digits)) {
    return { ok: true, kind: "tollfree_080", digits };
  }
  // 8자리 전국대표 (예: 15881588 → 1588-1588)
  if (/^(15|16|18)\d{6}$/.test(digits)) {
    return { ok: true, kind: "national_8digit", digits };
  }
  // 지역번호 유선 (02는 9~10자리, 그 외 10~11자리)
  if (/^02\d{7,8}$/.test(digits) || /^0[3-6]\d{8,9}$/.test(digits)) {
    return { ok: true, kind: "area_landline", digits };
  }
  if (/^010\d{8}$/.test(digits)) {
    if (opts?.hasLandlineOrRep === true) {
      return {
        ok: false,
        kind: "mobile_010",
        digits,
        reason: "mobile_010_only_when_no_landline_or_rep"
      };
    }
    return { ok: true, kind: "mobile_010", digits };
  }
  return { ok: false, digits, reason: "unsupported_number_kind" };
}

export function isOfficialMobileCli(raw: string): boolean {
  return classifyOfficialAccountNumber(raw, { hasLandlineOrRep: false }).kind === "mobile_010";
}

/**
 * 다중 등록 번호(부서별 1588 등) → 동일 공식계정 DCC 매칭.
 * 발·수신 분기:
 * - 대표자 개인 010 발신(오버레이=발신자 신원) → 개인 DCC
 * - 등록 번호로 걸려오거나(수신측 조회)·일반 조회 → 공식계정 DCC
 */
export type OfficialDccMatchMode = "official_dcc" | "personal_dcc";

export type OfficialDccMatchInput = {
  /** 조회 대상 번호가 공식계정에 등록된 010(개인 CLI)인지 */
  numberIsRegisteredMobile010: boolean;
  /** 해당 010이 활성 조직원의 개인 휴대폰과 일치하는지 */
  numberMatchesStaffPersonalPhone: boolean;
  /**
   * forCallOverlay: 수신자 기기에서 발신자 CLI 조회(=발신자 관점 outbound 신원)
   * lookup: 검색·디렉터리 등
   */
  context: "call_overlay_caller_identity" | "lookup" | "inbound_to_official_number";
};

export function resolveOfficialVsPersonalDccMode(
  input: OfficialDccMatchInput
): OfficialDccMatchMode {
  if (
    input.context === "call_overlay_caller_identity" &&
    input.numberIsRegisteredMobile010 &&
    input.numberMatchesStaffPersonalPhone
  ) {
    return "personal_dcc";
  }
  return "official_dcc";
}

/** 직원 등록 시 회사 띠배너·로고 통일 / 해제 시 회수 */
export const OFFICIAL_STAFF_BRANDING_POLICY = {
  applyCompanyStripBannerOnJoin: true,
  applyCompanyLogoOnJoin: true,
  revokeOnLeave: true
} as const;

export const OFFICIAL_BILLING_POLICY = {
  monthlyKrw: OFFICIAL_ACCOUNT_MONTHLY_KRW,
  vatIncluded: true,
  adminCompZeroKrw: true,
  adminCompTargetsKo: "지자체·복지기관 등 관리자 무상 승인 시 0원"
} as const;

export function resolveOfficialAccountStripBanner(
  ctx: StripBannerCallContext
): StripBannerResolveResult {
  return resolveOfficialStripBanner(ctx);
}
