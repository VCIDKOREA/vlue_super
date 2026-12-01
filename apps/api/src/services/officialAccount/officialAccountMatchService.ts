/**
 * 공식계정 번호 → DCC 매칭
 * - 등록된 어느 번호로 착신·조회돼도 동일 공식계정 DCC
 * - 대표자/조직원 개인 010 발신(오버레이 발신자 신원) → 개인 DCC
 */
import { prisma } from "../../db/client.js";
import { normalizeToE164KR, phoneMatchVariants } from "../../lib/phoneE164.js";
import {
  isOfficialMobileCli,
  resolveOfficialVsPersonalDccMode,
  resolveOfficialAccountStripBanner
} from "@vlue/shared";

export type OfficialMatchContext =
  | "call_overlay_caller_identity"
  | "lookup"
  | "inbound_to_official_number";

export type OfficialAccountMatchResult = {
  matched: true;
  mode: "official_dcc" | "personal_dcc";
  officialAccountId: string;
  companyNameLocked: string;
  logoUrl: string | null;
  dccFieldsJson: unknown;
  publicDirectoryJson: unknown;
  showcaseStyleJson: unknown;
  stripBannerJson: unknown;
  adminCompApproved: boolean;
  monthlyAmountKrw: number;
  matchedPhoneE164: string;
  numberKind: string;
  /** personal_dcc 일 때 */
  personalUserId?: string;
  stripBannerHint: ReturnType<typeof resolveOfficialAccountStripBanner>;
};

function digitsOnly(raw: string): string {
  return String(raw || "").replace(/\D/g, "");
}

export async function findOfficialAccountNumberByRaw(raw: string) {
  const e164 = normalizeToE164KR(String(raw || "").trim());
  const variants = e164 ? phoneMatchVariants(e164) : [];
  const digit = digitsOnly(raw);
  const or: Array<{ phoneE164?: string; phoneDigits?: string }> = [];
  for (const v of variants) or.push({ phoneE164: v });
  if (e164) or.push({ phoneE164: e164 });
  if (digit) or.push({ phoneDigits: digit });
  if (!or.length) return null;

  return prisma.officialAccountNumber.findFirst({
    where: {
      enabled: true,
      OR: or,
      officialAccount: {
        status: { in: ["active", "comp_approved"] }
      }
    },
    include: {
      officialAccount: {
        include: {
          staff: {
            where: { leftAt: null },
            select: {
              userId: true,
              role: true,
              companyBrandingApplied: true,
              user: { select: { id: true, phoneE164: true } }
            }
          }
        }
      }
    }
  });
}

export async function resolveOfficialAccountLookup(
  raw: string,
  opts?: {
    context?: OfficialMatchContext;
    /** 오버레이 수신자(viewer) — strip banner 힌트용 */
    viewerUserId?: string | null;
    viewerIsOfficial?: boolean;
  }
): Promise<OfficialAccountMatchResult | null> {
  const row = await findOfficialAccountNumberByRaw(raw);
  if (!row) return null;

  const account = row.officialAccount;
  const numberIsMobile010 =
    row.kind === "mobile_010" || isOfficialMobileCli(row.phoneE164);
  const staffMatch = account.staff.find(
    (s) =>
      s.user.phoneE164 &&
      (s.user.phoneE164 === row.phoneE164 ||
        digitsOnly(s.user.phoneE164) === row.phoneDigits)
  );

  const context: OfficialMatchContext =
    opts?.context ||
    (opts?.viewerUserId ? "call_overlay_caller_identity" : "lookup");

  const mode = resolveOfficialVsPersonalDccMode({
    numberIsRegisteredMobile010: numberIsMobile010,
    numberMatchesStaffPersonalPhone: Boolean(staffMatch),
    context
  });

  const peerIsOfficial = true;
  const stripBannerHint = resolveOfficialAccountStripBanner({
    viewerIsOfficial: Boolean(opts?.viewerIsOfficial),
    peerIsOfficial,
    callDirection:
      context === "call_overlay_caller_identity"
        ? "inbound"
        : context === "inbound_to_official_number"
          ? "inbound"
          : "idle"
  });

  return {
    matched: true,
    mode,
    officialAccountId: account.id,
    companyNameLocked: account.companyNameLocked,
    logoUrl: account.logoUrl,
    dccFieldsJson: account.dccFieldsJson,
    publicDirectoryJson: account.publicDirectoryJson,
    showcaseStyleJson: account.showcaseStyleJson,
    stripBannerJson: account.stripBannerJson,
    adminCompApproved: account.adminCompApproved,
    monthlyAmountKrw: account.monthlyAmountKrw,
    matchedPhoneE164: row.phoneE164,
    numberKind: row.kind,
    personalUserId: mode === "personal_dcc" ? staffMatch?.userId : undefined,
    stripBannerHint
  };
}

export function buildOfficialAccountLookupBody(match: OfficialAccountMatchResult) {
  return {
    matched: true,
    is_verified: true,
    source: match.mode === "official_dcc" ? "official_account" : "official_account_personal_outbound",
    profileKind: match.mode === "official_dcc" ? "official_account" : "personal_dcc",
    dccMode: match.mode,
    officialAccountId: match.officialAccountId,
    displayName: match.companyNameLocked,
    companyName: match.companyNameLocked,
    phoneE164: match.matchedPhoneE164,
    logo_url: match.logoUrl || "",
    image_url: match.logoUrl || "",
    membershipTier: "paid",
    officialAccount: {
      id: match.officialAccountId,
      companyNameLocked: match.companyNameLocked,
      dccFields: match.dccFieldsJson,
      publicDirectory: match.publicDirectoryJson,
      showcaseStyle: match.showcaseStyleJson,
      stripBanner: match.stripBannerJson,
      logoUrl: match.logoUrl,
      numberKind: match.numberKind,
      adminCompApproved: match.adminCompApproved,
      monthlyAmountKrw: match.monthlyAmountKrw
    },
    stripBanner: match.stripBannerHint,
    personalUserId: match.personalUserId || null
  };
}
