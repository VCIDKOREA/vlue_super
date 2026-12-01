import { prisma } from "../db/client.js";
import { absolutizeMediaUrl } from "../lib/mediaUrlGuard.js";
import { normalizeToE164KR, phoneMatchVariants } from "../lib/phoneE164.js";
import { isPlatformCeoHandle } from "./admin/platformAccountRoles.js";
import { hasCurrentSelfPaidEntitlement } from "./membership/paidEntitlementDb.js";
import { getVluePublicOrigin } from "./bizcard/bizcardPublicUrls.js";
import { buildViewerAccessContext } from "./follow/followService.js";
import { maskProfileForViewer, privacySelect } from "./follow/profileAccessControl.js";
import { mapPublicDisplayNames } from "./profileDisplayService.js";
import {
  buildAgencyDcpLookupBody,
  resolveAgencyCallRoute
} from "./agency/nationalAgencyDcpService.js";
import { formatPhoneDisplayKR } from "../lib/phoneDisplay.js";
import {
  PEER_REMOTE_SUMMARY,
  readOutgoingCallPathSignal
} from "./callPathPeerSignal.js";
import {
  buildOverlayShowcaseStyleStubFromJson,
  loadOverlayShowcaseStyleLite
} from "../lib/overlayLookupLite.js";
import {
  buildPublicDirectorySafeLookupBody,
  lookupPublicDirectoryByPhone
} from "./search/publicDirectoryService.js";
import {
  buildIntelligenceSafeLookupBody,
  resolvePhoneIntelligence
} from "./search/phoneIntelligenceLookup.js";
import {
  buildOfficialAccountLookupBody,
  resolveOfficialAccountLookup
} from "./officialAccount/officialAccountMatchService.js";

const EXPIRED_SUBTITLE = "??????????????????";
const EXPIRED_DETAIL = "?????????????????? ?? ??? ????????";

/** 통화 오버레이 — 전체 showcase JSONB SELECT 금지 (풀러 egress) */
async function overlayShowcaseStyleForUserId(userId: string | null | undefined): Promise<unknown | null> {
  const id = String(userId || "").trim();
  if (!id) return null;
  return loadOverlayShowcaseStyleLite(id);
}

/** 통화 조회 멤버십. 명함 행이 있어도 구독 주기가 끝나면 free. */
async function overlayCallMembershipTier(userId: string): Promise<"paid" | "free"> {
  try {
    return (await hasCurrentSelfPaidEntitlement(userId)) ? "paid" : "free";
  } catch {
    return "free";
  }
}

/**
 * 구독 만료이고 등록된 쇼케이스(페이지·갤러리·BGM)가 없으면 송출 OFF.
 * 네이티브는 명시 includeDigitalCard:false 를 안심팝업으로 본다.
 */
function applyLapsedCallShowcase(
  tier: "paid" | "free",
  showcaseStyle: unknown
): unknown {
  if (tier === "paid" || !showcaseStyle || typeof showcaseStyle !== "object") return showcaseStyle;
  const style = showcaseStyle as Record<string, unknown>;
  const pages = Array.isArray(style.pages) ? style.pages : [];
  const bgm = style.bgm;
  const hasBgm =
    Boolean(bgm && typeof bgm === "object" && !Array.isArray(bgm) && String((bgm as { audioUrl?: unknown }).audioUrl || "").trim()) ||
    Boolean(
      bgm &&
        typeof bgm === "object" &&
        Array.isArray((bgm as { playlist?: unknown }).playlist) &&
        ((bgm as { playlist: unknown[] }).playlist.length > 0)
    );
  if (pages.length > 0 || hasBgm || style.hasGallery === true) return style;
  return { ...style, includeDigitalCard: false };
}

/** B2B 대표가 등록한 DCC 워터마크 PNG. 없으면 빈 문자열 → 클라이언트는 VLUE 로고. */
async function loadB2bDccWatermarkUrl(userId: string): Promise<string> {
  const id = String(userId || "").trim();
  if (!id) return "";
  try {
    const ent = await prisma.b2BEnterpriseAccount.findFirst({
      where: {
        OR: [
          { adminUserId: id },
          { businessCards: { some: { userId: id } } },
          { corporateMembers: { some: { userId: id } } }
        ]
      },
      orderBy: { updatedAt: "desc" },
      select: { companyBrandingJson: true }
    });
    const branding = ent?.companyBrandingJson;
    if (!branding || typeof branding !== "object" || Array.isArray(branding)) return "";
    const url = String((branding as { watermarkUrl?: unknown }).watermarkUrl || "").trim();
    if (/^https?:\/\//i.test(url) || url.startsWith("data:image/png")) return url;
    return "";
  } catch {
    return "";
  }
}

async function officialCyanBadgeForUserId(userId: string): Promise<boolean> {
  try {
    const { hasOfficialCyanBadge } = await import("./membership/badgePolicyManager.js");
    return await hasOfficialCyanBadge(userId);
  } catch {
    return false;
  }
}

function expiredLineLookupBody(opts: {
  phoneE164: string;
  cardId?: string;
  userId?: string;
  graceEndsAt?: Date | null;
}) {
  const phoneDisplay = formatPhoneDisplayKR(opts.phoneE164);
  return {
    matched: true,
    is_verified: false,
    source: "expired_line",
    profileKind: "expired_line",
    lineBillingStatus: "grace",
    displayName: phoneDisplay,
    jobTitle: "",
    companyName: "",
    email: "",
    profile: {},
    website: "",
    photoFocus: "",
    image_url: "",
    logo_url: "",
    voice_url: null as string | null,
    phoneE164: opts.phoneE164,
    cardId: opts.cardId || "",
    userId: opts.userId || "",
    membershipTier: "free",
    expiredSubtitle: EXPIRED_SUBTITLE,
    expiredDetail: EXPIRED_DETAIL,
    graceEndsAt: opts.graceEndsAt ? opts.graceEndsAt.toISOString() : null,
    access: {
      isOwner: false,
      isActiveFollower: false,
      isMutualFollow: false,
      isShowcasePrivate: true
    },
    visibility: { phone: true, name: false, org: false, id: false }
  };
}

async function resolveLineBillingGate(e164: string) {
  const card = await prisma.businessCard.findFirst({
    where: {
      phoneE164: e164,
      /* 탈퇴 계정 명함은 회선 게이트·조회에서 제외 — ACTIVE 소유자만 */
      user: { status: "ACTIVE" }
    },
    select: {
      id: true,
      userId: true,
      phoneE164: true,
      lineSubscription: { select: { status: true, graceEndsAt: true } }
    }
  });
  const status = card?.lineSubscription?.status || "";
  if (status === "grace") {
    return { gate: "expired" as const, card };
  }
  if (status === "lapsed" || status === "cancelled") {
    return { gate: "unmatched" as const, card };
  }
  return { gate: "ok" as const, card };
}

/** CEO ?? VLUE ?????? (???????? ?? */
function ceoDefaultBrandLogoUrl(): string {
  return `${getVluePublicOrigin()}/vlue-brand-logo.svg`;
}

function pickProfileString(profileJson: unknown, keys: string[]): string | null {
  if (!profileJson || typeof profileJson !== "object") return null;
  const o = profileJson as Record<string, unknown>;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function firstStr(...values: unknown[]): string {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/** ?? ?? + (?? ?? ????) master DigitalCard ?? ?? */
function pickDccAccountFields(
  lineSnap: Record<string, unknown> | null | undefined,
  masterSnap: {
    accountType?: string;
    bankName?: string;
    accountNumber?: string;
    accountHolder?: string;
    isGroupVerified?: boolean;
    accountGroupDocName?: string;
  } | null | undefined,
  certified: boolean
) {
  const fromMaster = certified ? masterSnap : null;
  const accountNumber = String(
    firstStr(
      typeof lineSnap?.accountNumber === "string" ? lineSnap.accountNumber : "",
      fromMaster?.accountNumber
    ) || ""
  ).replace(/\D/g, "");
  return {
    accountType: firstStr(
      typeof lineSnap?.accountType === "string" ? lineSnap.accountType : "",
      fromMaster?.accountType
    ),
    bankName: firstStr(
      typeof lineSnap?.bankName === "string" ? lineSnap.bankName : "",
      fromMaster?.bankName
    ),
    accountNumber,
    accountHolder: firstStr(
      typeof lineSnap?.accountHolder === "string" ? lineSnap.accountHolder : "",
      fromMaster?.accountHolder
    ),
    isGroupVerified: Boolean(
      lineSnap?.isGroupVerified ?? fromMaster?.isGroupVerified ?? false
    ),
    accountGroupDocName: firstStr(
      typeof lineSnap?.accountGroupDocName === "string" ? lineSnap.accountGroupDocName : "",
      fromMaster?.accountGroupDocName
    )
  };
}

/**
 * ?????? ??? ?? ??export_snapshot_json ??? SELECT ??? ?????JSON path.
 * business_cards.company_name ???? ??? CEO?????(VCID KOREA ?? ??.
 */
async function loadOverlayOrgByUserId(userId: string): Promise<string> {
  const rows = await prisma.$queryRaw<Array<{ org: string | null }>>`
    SELECT COALESCE(
      NULLIF(TRIM(organization), ''),
      NULLIF(TRIM(export_snapshot_json->>'organization'), ''),
      NULLIF(TRIM(export_snapshot_json->>'companyName'), '')
    ) AS org
    FROM digital_cards
    WHERE user_id = ${userId}::uuid
    LIMIT 1
  `;
  return firstStr(rows[0]?.org);
}

/** ???????????????????? ????? ???????????? ??? */
function isPlaceholderBrandOrg(org: string): boolean {
  return /^vlue$/i.test(org.trim());
}

async function resolveOverlayCompanyName(opts: {
  lineCompany?: string | null;
  digitalOrg?: string | null;
  profileCompany?: string | null;
  userId: string;
}): Promise<string> {
  for (const candidate of [opts.lineCompany, opts.digitalOrg, opts.profileCompany]) {
    const v = firstStr(candidate);
    if (v && !isPlaceholderBrandOrg(v)) return v;
  }
  const fromDb = await loadOverlayOrgByUserId(opts.userId);
  if (fromDb && !isPlaceholderBrandOrg(fromDb)) return fromDb;
  return "";
}

function httpOnlyUrl(v: unknown): string {
  return absolutizeMediaUrl(v);
}

type ExportSnapLite = {
  name: string;
  title: string;
  email: string;
  website: string;
  fax: string;
  address: string;
  addressDetail: string;
  hqAddress: string;
  workplaceAddress: string;
  workplaceVerified: boolean;
  department: string;
  companyIntro: string;
  salesContent: string;
  customBackText: string;
  photoUrl: string;
  titlePhotoUrl: string;
  logoUrl: string;
  /** ??? ?? ??: top | center | bottom */
  photoFocus: string;
  noTitlePhoto: boolean;
  accountType: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  isGroupVerified: boolean;
  accountGroupDocName: string;
};

/**
 * export_snapshot_json ?? SELECT ?? ? Shared Pooler egress ?? ??.
 * JSON path ? ?? ??? ??? ??.
 */
async function loadExportSnapLite(userId: string): Promise<ExportSnapLite | null> {
  const rows = await prisma.$queryRaw<
    Array<{
      name: string | null;
      display_name: string | null;
      title: string | null;
      email: string | null;
      website: string | null;
      fax: string | null;
      address: string | null;
      address_detail: string | null;
      hq_address: string | null;
      workplace_address: string | null;
      workplace_verified: boolean | null;
      department: string | null;
      company_intro: string | null;
      sales_content: string | null;
      custom_back_text: string | null;
      photo_url: string | null;
      title_photo_url: string | null;
      logo_url: string | null;
      photo_focus: string | null;
      no_title_photo: boolean | null;
      account_type: string | null;
      bank_name: string | null;
      account_number: string | null;
      account_holder: string | null;
      is_group_verified: boolean | null;
      account_group_doc_name: string | null;
    }>
  >`
    SELECT
      NULLIF(TRIM(export_snapshot_json->>'name'), '') AS name,
      NULLIF(TRIM(export_snapshot_json->>'displayName'), '') AS display_name,
      NULLIF(TRIM(export_snapshot_json->>'title'), '') AS title,
      NULLIF(TRIM(export_snapshot_json->>'email'), '') AS email,
      NULLIF(TRIM(export_snapshot_json->>'website'), '') AS website,
      NULLIF(TRIM(export_snapshot_json->>'fax'), '') AS fax,
      NULLIF(TRIM(export_snapshot_json->>'address'), '') AS address,
      NULLIF(TRIM(export_snapshot_json->>'addressDetail'), '') AS address_detail,
      NULLIF(TRIM(export_snapshot_json->>'hqAddress'), '') AS hq_address,
      NULLIF(TRIM(export_snapshot_json->>'workplaceAddress'), '') AS workplace_address,
      CASE
        WHEN export_snapshot_json ? 'workplaceVerified'
          THEN (export_snapshot_json->>'workplaceVerified')::boolean
        ELSE NULL
      END AS workplace_verified,
      NULLIF(TRIM(export_snapshot_json->>'department'), '') AS department,
      NULLIF(TRIM(export_snapshot_json->>'companyIntro'), '') AS company_intro,
      NULLIF(TRIM(export_snapshot_json->>'salesContent'), '') AS sales_content,
      NULLIF(TRIM(export_snapshot_json->>'customBackText'), '') AS custom_back_text,
      COALESCE(
        NULLIF(TRIM(photo_url), ''),
        NULLIF(TRIM(export_snapshot_json->>'photoUrl'), '')
      ) AS photo_url,
      NULLIF(TRIM(export_snapshot_json->>'titlePhotoUrl'), '') AS title_photo_url,
      COALESCE(
        NULLIF(TRIM(logo_url), ''),
        NULLIF(TRIM(export_snapshot_json->>'logoUrl'), '')
      ) AS logo_url,
      NULLIF(TRIM(export_snapshot_json->>'photoFocus'), '') AS photo_focus,
      CASE
        WHEN export_snapshot_json ? 'noTitlePhoto'
          THEN (export_snapshot_json->>'noTitlePhoto')::boolean
        ELSE NULL
      END AS no_title_photo,
      NULLIF(TRIM(export_snapshot_json->>'accountType'), '') AS account_type,
      NULLIF(TRIM(export_snapshot_json->>'bankName'), '') AS bank_name,
      NULLIF(TRIM(export_snapshot_json->>'accountNumber'), '') AS account_number,
      NULLIF(TRIM(export_snapshot_json->>'accountHolder'), '') AS account_holder,
      CASE
        WHEN export_snapshot_json ? 'isGroupVerified'
          THEN (export_snapshot_json->>'isGroupVerified')::boolean
        ELSE NULL
      END AS is_group_verified,
      NULLIF(TRIM(export_snapshot_json->>'accountGroupDocName'), '') AS account_group_doc_name
    FROM digital_cards
    WHERE user_id = ${userId}::uuid
    LIMIT 1
  `;
  const s = rows[0];
  if (!s) return null;
  return {
    name: firstStr(s.name, s.display_name),
    title: firstStr(s.title),
    email: firstStr(s.email),
    website: firstStr(s.website),
    fax: firstStr(s.fax),
    address: firstStr(s.address, s.hq_address),
    addressDetail: firstStr(s.address_detail),
    hqAddress: firstStr(s.hq_address, s.address),
    workplaceAddress: firstStr(s.workplace_address),
    workplaceVerified: Boolean(s.workplace_verified),
    department: firstStr(s.department),
    companyIntro: firstStr(s.company_intro),
    salesContent: firstStr(s.sales_content),
    customBackText: firstStr(s.custom_back_text),
    photoUrl: httpOnlyUrl(s.photo_url),
    titlePhotoUrl: httpOnlyUrl(s.title_photo_url),
    logoUrl: httpOnlyUrl(s.logo_url),
    photoFocus: firstStr(s.photo_focus),
    noTitlePhoto: Boolean(s.no_title_photo),
    accountType: firstStr(s.account_type),
    bankName: firstStr(s.bank_name),
    accountNumber: String(s.account_number || "").replace(/\D/g, ""),
    accountHolder: firstStr(s.account_holder),
    isGroupVerified: Boolean(s.is_group_verified),
    accountGroupDocName: firstStr(s.account_group_doc_name)
  };
}

/** ??????? ????????????User.email + snap lite + profileJson */
function buildContactProfile(opts: {
  userEmail?: string | null;
  exportSnap?: ExportSnapLite | Record<string, unknown> | null;
  profileJson?: Record<string, unknown> | null;
}): Record<string, unknown> {
  const snap = opts.exportSnap || {};
  const pj = opts.profileJson || {};
  const email = firstStr(
    (snap as ExportSnapLite).email,
    (snap as Record<string, unknown>).email,
    opts.userEmail,
    pj.email,
    pj.contactEmail,
    pj.mail
  );
  const website = firstStr(
    (snap as ExportSnapLite).website,
    (snap as Record<string, unknown>).website,
    pj.website,
    pj.homepage,
    pj.url,
    pj.web
  );
  const fax = firstStr(
    (snap as ExportSnapLite).fax,
    (snap as Record<string, unknown>).fax,
    pj.fax,
    pj.officePhone,
    pj.faxNumber,
    pj.tel,
    pj.landline
  );
  const address = firstStr(
    (snap as ExportSnapLite).hqAddress,
    (snap as ExportSnapLite).address,
    (snap as Record<string, unknown>).hqAddress,
    (snap as Record<string, unknown>).address,
    pj.address,
    pj.businessAddress,
    pj.companyAddress,
    pj.roadAddress
  );
  const hqAddress = firstStr(
    (snap as ExportSnapLite).hqAddress,
    (snap as Record<string, unknown>).hqAddress,
    address
  );
  const workplaceAddress = firstStr(
    (snap as ExportSnapLite).workplaceAddress,
    (snap as Record<string, unknown>).workplaceAddress,
    pj.workplaceAddress
  );
  const workplaceVerified = Boolean(
    (snap as ExportSnapLite).workplaceVerified ||
      (snap as Record<string, unknown>).workplaceVerified ||
      pj.workplaceVerified
  );
  const department = firstStr(
    (snap as ExportSnapLite).department,
    (snap as Record<string, unknown>).department,
    pj.department,
    pj.dept,
    pj.team
  );
  const title = firstStr(
    (snap as ExportSnapLite).title,
    (snap as Record<string, unknown>).title,
    pj.title,
    pj.jobTitle
  );
  const intro = firstStr(
    pj.intro,
    pj.companyIntro,
    (snap as ExportSnapLite).companyIntro,
    (snap as Record<string, unknown>).companyIntro
  );
  const sales = firstStr(
    pj.salesPitch,
    pj.promo,
    pj.salesContent,
    (snap as ExportSnapLite).salesContent,
    (snap as Record<string, unknown>).salesContent
  );
  const customBackText = firstStr(
    pj.customBackText,
    pj.backText,
    pj.letteringBackText,
    (snap as ExportSnapLite).customBackText,
    (snap as Record<string, unknown>).customBackText
  );
  return {
    ...pj,
    email,
    contactEmail: email,
    website,
    fax,
    address,
    hqAddress,
    workplaceAddress,
    workplaceVerified,
    department,
    title,
    jobTitle: title || firstStr(pj.jobTitle),
    intro,
    companyIntro: intro,
    salesContent: sales,
    customBackText,
    backText: customBackText,
    photoUrl:
      firstStr(
        (snap as ExportSnapLite).photoUrl,
        (snap as Record<string, unknown>).photoUrl,
        pj.photoUrl,
        pj.image_url,
        pj.imageUrl
      ) || undefined,
    titlePhotoUrl:
      firstStr(
        (snap as ExportSnapLite).titlePhotoUrl,
        (snap as Record<string, unknown>).titlePhotoUrl,
        pj.titlePhotoUrl
      ) || undefined,
    noTitlePhoto: Boolean(
      (snap as ExportSnapLite).noTitlePhoto ||
        (snap as Record<string, unknown>).noTitlePhoto ||
        pj.noTitlePhoto
    ),
    logoUrl:
      firstStr(
        (snap as ExportSnapLite).logoUrl,
        (snap as Record<string, unknown>).logoUrl,
        pj.logoUrl,
        pj.logo_url
      ) || undefined,
    photoFocus:
      firstStr(
        (snap as ExportSnapLite).photoFocus,
        (snap as Record<string, unknown>).photoFocus,
        pj.photoFocus
      ) || undefined,
    accountType:
      firstStr(
        (snap as ExportSnapLite).accountType,
        (snap as Record<string, unknown>).accountType,
        pj.accountType
      ) || undefined,
    bankName:
      firstStr(
        (snap as ExportSnapLite).bankName,
        (snap as Record<string, unknown>).bankName,
        pj.bankName
      ) || undefined,
    accountNumber:
      String(
        firstStr(
          (snap as ExportSnapLite).accountNumber,
          (snap as Record<string, unknown>).accountNumber,
          pj.accountNumber
        ) || ""
      ).replace(/\D/g, "") || undefined,
    accountHolder:
      firstStr(
        (snap as ExportSnapLite).accountHolder,
        (snap as Record<string, unknown>).accountHolder,
        pj.accountHolder
      ) || undefined,
    isGroupVerified: Boolean(
      (snap as ExportSnapLite).isGroupVerified ||
        (snap as Record<string, unknown>).isGroupVerified ||
        pj.isGroupVerified
    ),
    accountGroupDocName:
      firstStr(
        (snap as ExportSnapLite).accountGroupDocName,
        (snap as Record<string, unknown>).accountGroupDocName,
        pj.accountGroupDocName
      ) || undefined
  };
}

type LookupOptions = {
  viewerId?: string | null;
  /**
   * ?? ?? ??(OG/??????????)??
   * ??????? ????????? ??????? ??? ?? ????? ???????????.
   * (?????? ????? ???? ??? ??? ??????? ??????????? ????
   */
  forPublicOgShare?: boolean;
  /** ??? ?????? ????? DB?export ?????? ????? ?? ??????? */
  forCallOverlay?: boolean;
  /** ????????????????normal | abnormal */
  dcpRoute?: string | null;
};

function attachPeerPath<T extends Record<string, unknown>>(
  body: T,
  peer: { reasons: string[] } | null
): T {
  if (!peer?.reasons?.length) return body;
  const prev =
    body.dcp && typeof body.dcp === "object" ? (body.dcp as Record<string, unknown>) : {};
  return {
    ...body,
    dcp: {
      ...prev,
      routeStatus: "abnormal",
      pathVerify: true,
      warning: PEER_REMOTE_SUMMARY,
      reasons: ["peer_remote_outgoing", ...peer.reasons]
    }
  };
}

async function lookupCardForCallOverlay(raw: string, opts: LookupOptions) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length > 0 && digits.length < 8) {
    const agencyRoute = await resolveAgencyCallRoute({
      number: raw,
      forceRoute: opts.dcpRoute
    });
    if (agencyRoute.status === "abnormal") {
      const agency = agencyRoute.agency;
      const body = agency
        ? buildAgencyDcpLookupBody(agency, "abnormal", agencyRoute.warning)
        : {
            matched: true,
            is_verified: false,
            source: "national_agency_dcp",
            profileKind: "dcp",
            displayName: "??????",
            dcp: { routeStatus: "abnormal", warning: agencyRoute.warning }
          };
      return { status: 200 as const, body };
    }
    if (agencyRoute.status === "normal") {
      return {
        status: 200 as const,
        body: buildAgencyDcpLookupBody(agencyRoute.agency, "normal")
      };
    }
  }

  const e164 = normalizeToE164KR(String(raw || "").trim());
  if (!e164) {
    return { status: 400 as const, body: { error: "??????? ???????????.", matched: false } };
  }

  /** 공식계정: 오버레이=발신자 CLI → 010 조직원 발신은 개인 DCC, 그 외 등록번호는 공식 DCC */
  try {
    const officialMatch = await resolveOfficialAccountLookup(raw, {
      context: "call_overlay_caller_identity",
      viewerUserId: opts.viewerId
    });
    if (officialMatch?.mode === "official_dcc") {
      return {
        status: 200 as const,
        body: buildOfficialAccountLookupBody(officialMatch)
      };
    }
  } catch {
    /* 공식계정 테이블 미적용 환경 등 — 기존 경로 유지 */
  }

  const phoneKeys = [...new Set([...phoneMatchVariants(String(raw || "")), ...phoneMatchVariants(e164)])];

  const [peer, card] = await Promise.all([
    readOutgoingCallPathSignal(e164),
    prisma.businessCard.findFirst({
    where: {
      phoneE164: { in: phoneKeys },
      /* DELETED/INACTIVE 소유 명함은 무시 — 재가입 ACTIVE 유저.phoneE164 폴백으로 넘김 */
      user: { status: "ACTIVE" }
    },
    select: {
      id: true,
      userId: true,
      phoneE164: true,
      displayName: true,
      jobTitle: true,
      companyName: true,
      verificationStatus: true,
      kind: true,
      dccSnapshotJson: true,
      profileJson: true,
      lineSubscription: { select: { status: true, graceEndsAt: true } },
      user: {
        select: {
          id: true,
          publicHandle: true,
          legalName: true,
          email: true,
          phoneE164: true,
          identityVerified: true,
          isShowcasePrivate: true,
          status: true,
          businessProfile: { select: { companyName: true, jobTitle: true } },
          digitalCard: {
            select: {
              photoUrl: true,
              logoUrl: true,
              displayName: true,
              titleSnapshot: true,
              organization: true
            }
          },
          subscriptions: {
            where: { status: "active" },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { cycleEndAt: true, cycleStartAt: true }
          }
        }
      }
    }
  })
  ]);

  const sub = card?.lineSubscription?.status || "";
  if (card && sub === "grace") {
    return {
      status: 200 as const,
      body: attachPeerPath(
        expiredLineLookupBody({
          phoneE164: card.phoneE164,
          cardId: card.id,
          userId: card.userId,
          graceEndsAt: card.lineSubscription?.graceEndsAt || null
        }) as Record<string, unknown>,
        peer
      )
    };
  }
  if (card && (sub === "lapsed" || sub === "cancelled")) {
    return {
      status: 200 as const,
      body: attachPeerPath({ matched: false, phoneE164: e164, source: "lapsed_line" }, peer)
    };
  }

  if (card && card.verificationStatus === "approved") {
    const lineSnap =
      card.dccSnapshotJson && typeof card.dccSnapshotJson === "object"
        ? (card.dccSnapshotJson as Record<string, unknown>)
        : null;
    const certified = Boolean(card.user.phoneE164) && card.phoneE164 === card.user.phoneE164;
    const masterSnap = await loadExportSnapLite(card.user.id);
    const accountFields = pickDccAccountFields(lineSnap, masterSnap, certified);
    const exportSnap = {
      name: firstStr(lineSnap?.name, lineSnap?.displayName, certified ? masterSnap?.name : ""),
      title: firstStr(lineSnap?.title, certified ? masterSnap?.title : ""),
      email: firstStr(lineSnap?.email, certified ? masterSnap?.email : ""),
      website: firstStr(lineSnap?.website, certified ? masterSnap?.website : ""),
      fax: firstStr(lineSnap?.fax, certified ? masterSnap?.fax : ""),
      address: firstStr(lineSnap?.address, certified ? masterSnap?.address : ""),
      department: firstStr(lineSnap?.department, certified ? masterSnap?.department : ""),
      companyIntro: firstStr(lineSnap?.companyIntro, certified ? masterSnap?.companyIntro : ""),
      salesContent: firstStr(lineSnap?.salesContent, certified ? masterSnap?.salesContent : ""),
      customBackText: firstStr(lineSnap?.customBackText, certified ? masterSnap?.customBackText : ""),
      photoUrl: certified
        ? httpOnlyUrl(masterSnap?.photoUrl) || httpOnlyUrl(lineSnap?.photoUrl) || ""
        : httpOnlyUrl(lineSnap?.photoUrl) || "",
      titlePhotoUrl: certified
        ? httpOnlyUrl(masterSnap?.titlePhotoUrl) || ""
        : httpOnlyUrl(lineSnap?.titlePhotoUrl) || "",
      noTitlePhoto: Boolean(
        certified ? masterSnap?.noTitlePhoto : (lineSnap?.noTitlePhoto ?? false)
      ),
      logoUrl: certified
        ? httpOnlyUrl(masterSnap?.logoUrl) || ""
        : httpOnlyUrl(lineSnap?.logoUrl) || "",
      photoFocus: firstStr(
        certified ? masterSnap?.photoFocus : lineSnap?.photoFocus,
        lineSnap?.photoFocus,
        masterSnap?.photoFocus
      ),
      ...accountFields
    };
    const profile = buildContactProfile({
      userEmail: certified ? card.user.email : null,
      exportSnap,
      profileJson: (card.profileJson as Record<string, unknown> | null) ?? null
    });
    const rawTitle = firstStr(
      lineSnap?.title,
      card.jobTitle,
      exportSnap?.title,
      certified ? card.user.digitalCard?.titleSnapshot : "",
      card.user.businessProfile?.jobTitle
    );
    const email = firstStr(profile.email, certified ? card.user.email : "");
    const displayName = firstStr(
      lineSnap?.name,
      lineSnap?.displayName,
      card.displayName,
      exportSnap?.name,
      card.user.digitalCard?.displayName,
      card.user.legalName
    );
    const photo =
      pickProfileString(profile, ["image_url", "imageUrl", "photo_url", "portrait_url", "photoUrl"]) ||
      (typeof card.user.digitalCard?.photoUrl === "string" && card.user.digitalCard.photoUrl.trim()) ||
      "";
    const isCeo = isPlatformCeoHandle(card.user.publicHandle);
    const imageUrl = photo || (isCeo ? ceoDefaultBrandLogoUrl() : "");
    const companyName = await resolveOverlayCompanyName({
      lineCompany: card.companyName,
      digitalOrg: card.user.digitalCard?.organization,
      profileCompany: card.user.businessProfile?.companyName,
      userId: card.user.id
    });
    const authSub = card.user.subscriptions?.[0];
    const callTier = await overlayCallMembershipTier(card.user.id);
    const dccWatermarkUrl = await loadB2bDccWatermarkUrl(card.user.id);
    /* 멀티프로필 연락처 지정 — 조회자 번호가 지정돼 있을 때만 해당 프로필로 송출 */
    let routedAgent: {
      id?: string;
      photoUrl?: string | null;
      title?: string;
      department?: string;
      dccSnapshotJson?: unknown;
      showcaseLiveStyleJson?: unknown;
      showcaseStyleJson?: unknown;
    } | null = null;
    try {
      const viewerId = opts.viewerId || null;
      let viewerPhone: string | null = null;
      if (viewerId) {
        const viewer = await prisma.user.findUnique({
          where: { id: viewerId },
          select: { phoneE164: true }
        });
        viewerPhone = viewer?.phoneE164 || null;
      }
      const { resolveAgentProfileForPeer } = await import("./dcc/dccAgentProfileService.js");
      const resolved = await resolveAgentProfileForPeer(card.user.id, viewerPhone);
      if (resolved?.viaContact) routedAgent = resolved.profile;
    } catch {
      routedAgent = null;
    }
    const agentDcc =
      routedAgent?.dccSnapshotJson && typeof routedAgent.dccSnapshotJson === "object"
        ? (routedAgent.dccSnapshotJson as Record<string, unknown>)
        : null;
    const routedTitle = routedAgent
      ? firstStr(routedAgent?.title, agentDcc?.title, rawTitle)
      : rawTitle;
    const routedDisplayName = routedAgent
      ? firstStr(agentDcc?.name, agentDcc?.displayName, displayName)
      : displayName;
    const routedPhoto = routedAgent
      ? httpOnlyUrl(agentDcc?.photoUrl) ||
        (typeof routedAgent?.photoUrl === "string" ? httpOnlyUrl(routedAgent.photoUrl) : "") ||
        imageUrl
      : imageUrl;
    const routedLogo = routedAgent
      ? httpOnlyUrl(agentDcc?.logoUrl) ||
        firstStr(card.user.digitalCard?.logoUrl, pickProfileString(profile, ["logoUrl", "logo_url"])) ||
        (isCeo ? ceoDefaultBrandLogoUrl() : "")
      : firstStr(
          card.user.digitalCard?.logoUrl,
          pickProfileString(profile, ["logoUrl", "logo_url"])
        ) || (isCeo ? ceoDefaultBrandLogoUrl() : "");
    let showcaseStyle = await overlayShowcaseStyleForUserId(card.user.id);
    if (routedAgent) {
      const live = routedAgent.showcaseLiveStyleJson || routedAgent.showcaseStyleJson;
      /* 멀티프로필 라우팅도 lite 와 동일 계약: includeDigitalCard 삼상태 보존
       * (키 누락을 false 로 주입하지 않음) + 콘텐츠 스텁. */
      const agentStub = buildOverlayShowcaseStyleStubFromJson(live);
      if (agentStub) {
        agentStub.agentProfileId = routedAgent.id || undefined;
        showcaseStyle = agentStub;
      }
    }
    showcaseStyle = applyLapsedCallShowcase(callTier, showcaseStyle);
    const softNamesBiz = await mapPublicDisplayNames([card.user.id]);
    const softDisplayNameBiz =
      softNamesBiz.get(card.user.id) || firstStr(card.user.legalName, routedDisplayName);
    return {
      status: 200 as const,
      body: attachPeerPath(
        {
          matched: true,
          is_verified: true,
          vlue_verified_badge: await officialCyanBadgeForUserId(card.user.id),
          source: "business_card",
          userId: card.user.id,
          cardId: card.id,
          kind: card.kind,
          displayName: routedDisplayName,
          legalName: firstStr(card.user.legalName),
          softDisplayName: softDisplayNameBiz,
          jobTitle: routedTitle,
          companyName: routedAgent
            ? firstStr(agentDcc?.organization, agentDcc?.companyName, companyName)
            : companyName,
          membershipTier: callTier,
          email,
          profile,
          website: routedAgent ? firstStr(agentDcc?.website, profile.website) : firstStr(profile.website),
          photoFocus: routedAgent
            ? firstStr(agentDcc?.photoFocus, profile.photoFocus, exportSnap?.photoFocus)
            : firstStr(profile.photoFocus, exportSnap?.photoFocus),
          titlePhotoUrl: routedAgent
            ? firstStr(agentDcc?.titlePhotoUrl, profile.titlePhotoUrl, exportSnap?.titlePhotoUrl)
            : firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
          noTitlePhoto: Boolean(
            routedAgent
              ? (agentDcc?.noTitlePhoto ?? profile.noTitlePhoto ?? exportSnap?.noTitlePhoto)
              : profile.noTitlePhoto || exportSnap?.noTitlePhoto
          ),
          accountType: accountFields.accountType || undefined,
          bankName: accountFields.bankName || undefined,
          accountNumber: accountFields.accountNumber || undefined,
          accountHolder: accountFields.accountHolder || undefined,
          isGroupVerified: accountFields.isGroupVerified,
          accountGroupDocName: accountFields.accountGroupDocName || undefined,
          authCycleEndAt: authSub?.cycleEndAt ? authSub.cycleEndAt.toISOString() : null,
          authPaidAt: authSub?.cycleStartAt ? authSub.cycleStartAt.toISOString() : null,
          digitalCardActive: callTier === "paid" && Boolean(card.user.digitalCard),
          showcaseStyle,
          image_url: routedPhoto,
          logo_url: routedLogo,
          dccWatermarkUrl,
          voice_url: null,
          phoneE164: card.phoneE164,
          publicHandle: card.user.publicHandle || "",
          access: {
            isOwner: false,
            isActiveFollower: false,
            isMutualFollow: false,
            isShowcasePrivate: Boolean(card.user.isShowcasePrivate)
          },
          visibility: { phone: true, name: true, org: true, id: true }
        },
        peer
      )
    };
  }

  /* 유료·가족 회원은 본인인증/DCC 명함이 없어도 통화 조회에 매칭한다.
   * (이전: identityVerified 또는 digitalCard 필수 → 쇼케이스 미설정 유료회원이 미등록으로 떨어짐) */
  const user = await prisma.user.findFirst({
    where: {
      phoneE164: { in: phoneKeys },
      status: { not: "DELETED" },
      NOT: { accountStatus: "suspended" }
    },
    select: {
      id: true,
      publicHandle: true,
      legalName: true,
      email: true,
      identityVerified: true,
      isShowcasePrivate: true,
      phoneE164: true,
      businessProfile: { select: { companyName: true, jobTitle: true } },
      digitalCard: {
        select: {
          photoUrl: true,
          logoUrl: true,
          displayName: true,
          titleSnapshot: true,
          organization: true
        }
      },
      subscriptions: {
        where: { status: "active" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { cycleEndAt: true, cycleStartAt: true }
      }
    }
  });

  if (user) {
    const exportSnap = user.digitalCard ? await loadExportSnapLite(user.id) : null;
    const profile = buildContactProfile({
      userEmail: user.email,
      exportSnap,
      profileJson: null
    });
    const isCeo = isPlatformCeoHandle(user.publicHandle);
    const photo =
      pickProfileString(profile, ["image_url", "imageUrl", "photo_url", "portrait_url", "photoUrl"]) ||
      (typeof user.digitalCard?.photoUrl === "string" && user.digitalCard.photoUrl.trim()) ||
      "";
    const companyName = await resolveOverlayCompanyName({
      digitalOrg: user.digitalCard?.organization,
      profileCompany: user.businessProfile?.companyName,
      userId: user.id
    });
    const sub = user.subscriptions?.[0];
    const callTier = await overlayCallMembershipTier(user.id);
    const dccWatermarkUrl = await loadB2bDccWatermarkUrl(user.id);
    const showcaseStyle = applyLapsedCallShowcase(
      callTier,
      await overlayShowcaseStyleForUserId(user.id)
    );
    /** DCC/명함 실명 — 항상 legalName 우선. softDisplayName 은 빅푸시·탭로고 등 소프트 표기 */
    const legalDisplayName = firstStr(user.legalName, user.digitalCard?.displayName, exportSnap?.name);
    const softNames = await mapPublicDisplayNames([user.id]);
    const softDisplayName = softNames.get(user.id) || legalDisplayName;
    return {
      status: 200 as const,
      body: attachPeerPath(
        {
          matched: true,
          is_verified:
            Boolean(user.identityVerified) || Boolean(user.digitalCard) || callTier === "paid",
          vlue_verified_badge: await officialCyanBadgeForUserId(user.id),
          source: "user_mobile",
          userId: user.id,
          displayName: legalDisplayName,
          legalName: firstStr(user.legalName),
          softDisplayName,
          publicHandle: user.publicHandle || "",
          jobTitle: firstStr(
            exportSnap?.title,
            user.digitalCard?.titleSnapshot,
            user.businessProfile?.jobTitle
          ),
          companyName,
          membershipTier: callTier,
          email: firstStr(profile.email, user.email),
          profile,
          website: firstStr(profile.website),
          photoFocus: firstStr(profile.photoFocus, exportSnap?.photoFocus),
          titlePhotoUrl: firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
          noTitlePhoto: Boolean(profile.noTitlePhoto || exportSnap?.noTitlePhoto),
          accountType: exportSnap?.accountType || undefined,
          bankName: exportSnap?.bankName || undefined,
          accountNumber: exportSnap?.accountNumber || undefined,
          accountHolder: exportSnap?.accountHolder || undefined,
          isGroupVerified: Boolean(exportSnap?.isGroupVerified),
          accountGroupDocName: exportSnap?.accountGroupDocName || undefined,
          authCycleEndAt: sub?.cycleEndAt ? sub.cycleEndAt.toISOString() : null,
          authPaidAt: sub?.cycleStartAt ? sub.cycleStartAt.toISOString() : null,
          digitalCardActive: callTier === "paid" && Boolean(user.digitalCard),
          showcaseStyle,
          image_url: photo || (isCeo ? ceoDefaultBrandLogoUrl() : null),
          logo_url:
            firstStr(
              user.digitalCard?.logoUrl,
              pickProfileString(profile, ["logoUrl", "logo_url"])
            ) || (isCeo ? ceoDefaultBrandLogoUrl() : null),
          dccWatermarkUrl,
          voice_url: null,
          phoneE164: user.phoneE164,
          access: {
            isOwner: false,
            isActiveFollower: false,
            isMutualFollow: false,
            isShowcasePrivate: Boolean(user.isShowcasePrivate)
          },
          visibility: { phone: true, name: true, org: true, id: true }
        },
        peer
      )
    };
  }

  /* Layer 2–3: 공공 디렉터리 → 네이버/카카오 플레이스 → 커뮤니티 제보 */
  const intelligence = await resolvePhoneIntelligence(e164).catch(() => null);
  if (intelligence?.displayName) {
    return {
      status: 200 as const,
      body: attachPeerPath(buildIntelligenceSafeLookupBody(intelligence), peer)
    };
  }

  /* 폴백: 런타임 디렉터리만 (env ON) */
  const directoryHit = await lookupPublicDirectoryByPhone(e164).catch(() => null);
  if (directoryHit) {
    return {
      status: 200 as const,
      body: attachPeerPath(
        {
          ...buildPublicDirectorySafeLookupBody(directoryHit),
          vlueIntelligenceFound: true,
          intelligenceBadge: "VLUE 스마트 인텔리전스로 찾은 번호입니다"
        },
        peer
      )
    };
  }

  return {
    status: 200 as const,
    body: attachPeerPath({ matched: false, phoneE164: e164, source: "unmatched" }, peer)
  };
}

/** 번호 → 명함/회원 조회 (GET /lookup · GET /by-number) */
export async function lookupCardByRawNumber(raw: string, opts: LookupOptions = {}) {
  if (opts.forCallOverlay) {
    return lookupCardForCallOverlay(raw, opts);
  }
  const viewerId = opts.viewerId ?? null;
  const agencyRoute = await resolveAgencyCallRoute({
    number: raw,
    forceRoute: opts.dcpRoute
  });
  if (agencyRoute.status === "abnormal") {
    const agency = agencyRoute.agency;
    const body = agency
      ? buildAgencyDcpLookupBody(agency, "abnormal", agencyRoute.warning)
      : {
          matched: true,
          is_verified: false,
          source: "national_agency_dcp",
          profileKind: "dcp",
          displayName: "??????",
          companyName: "",
          phoneE164: String(raw || "").replace(/\D/g, ""),
          website: "",
          image_url: "",
          logo_url: "",
          membershipTier: "paid",
          profile: {},
          dcp: {
            id: "",
            agencyName: "",
            shortNumber: String(raw || "").replace(/\D/g, ""),
            officialWebsite: "",
            logoUrl: "",
            logoResourceName: "",
            routeStatus: "abnormal",
            warning: agencyRoute.warning
          }
        };
    return { status: 200 as const, body };
  }
  if (agencyRoute.status === "normal") {
    return {
      status: 200 as const,
      body: buildAgencyDcpLookupBody(agencyRoute.agency, "normal")
    };
  }

  const e164 = normalizeToE164KR(raw.trim());
  if (!e164) {
    return { status: 400 as const, body: { error: "??????? ???????????.", matched: false } };
  }

  /** 검색·조회: 공식계정 등록 번호 → 항상 동일 공식 DCC (다중 번호 통일) */
  try {
    const officialMatch = await resolveOfficialAccountLookup(raw, {
      context: "lookup",
      viewerUserId: opts.viewerId
    });
    if (officialMatch?.mode === "official_dcc") {
      return {
        status: 200 as const,
        body: buildOfficialAccountLookupBody(officialMatch)
      };
    }
  } catch {
    /* ignore */
  }

  const billingGate = await resolveLineBillingGate(e164);
  if (billingGate.gate === "expired" && billingGate.card) {
    return {
      status: 200 as const,
      body: expiredLineLookupBody({
        phoneE164: billingGate.card.phoneE164,
        cardId: billingGate.card.id,
        userId: billingGate.card.userId,
        graceEndsAt: billingGate.card.lineSubscription?.graceEndsAt || null
      })
    };
  }
  if (billingGate.gate === "unmatched") {
    /* ??? ??????? ????? ??? ???????? ????? user/unmatched ????*/
  } else {
  const card = await prisma.businessCard.findFirst({
    where: { phoneE164: e164, verificationStatus: "approved" },
    include: {
      user: {
        select: {
          ...privacySelect,
          legalName: true,
          publicHandle: true,
          email: true,
          phoneE164: true,
          digitalCard: {
            select: {
              photoUrl: true,
              logoUrl: true,
              displayName: true,
              titleSnapshot: true,
              membershipTierSnapshot: true
            }
          }
        }
      }
    }
  });

  if (card) {
    const lineSnap =
      card.dccSnapshotJson && typeof card.dccSnapshotJson === "object"
        ? (card.dccSnapshotJson as Record<string, unknown>)
        : null;
    const certified = Boolean(card.user.phoneE164) && card.phoneE164 === card.user.phoneE164;
    const masterSnap = await loadExportSnapLite(card.user.id);
    const accountFields = pickDccAccountFields(lineSnap, masterSnap, certified);
    const exportSnap = {
      name: firstStr(lineSnap?.name, lineSnap?.displayName, certified ? masterSnap?.name : ""),
      title: firstStr(lineSnap?.title, certified ? masterSnap?.title : ""),
      email: firstStr(lineSnap?.email, certified ? masterSnap?.email : ""),
      website: firstStr(lineSnap?.website, certified ? masterSnap?.website : ""),
      fax: firstStr(lineSnap?.fax, certified ? masterSnap?.fax : ""),
      address: firstStr(lineSnap?.address, certified ? masterSnap?.address : ""),
      department: firstStr(lineSnap?.department, certified ? masterSnap?.department : ""),
      companyIntro: firstStr(lineSnap?.companyIntro, certified ? masterSnap?.companyIntro : ""),
      salesContent: firstStr(lineSnap?.salesContent, certified ? masterSnap?.salesContent : ""),
      customBackText: firstStr(lineSnap?.customBackText, certified ? masterSnap?.customBackText : ""),
      photoUrl: certified
        ? httpOnlyUrl(masterSnap?.photoUrl) || httpOnlyUrl(lineSnap?.photoUrl) || ""
        : httpOnlyUrl(lineSnap?.photoUrl) || "",
      /* ??? ??: ????DigitalCard? ????????? ??? (??? ??? ??? ??) */
      titlePhotoUrl: certified
        ? httpOnlyUrl(masterSnap?.titlePhotoUrl) || ""
        : httpOnlyUrl(lineSnap?.titlePhotoUrl) || "",
      noTitlePhoto: Boolean(
        certified ? masterSnap?.noTitlePhoto : (lineSnap?.noTitlePhoto ?? false)
      ),
      logoUrl: certified
        ? httpOnlyUrl(masterSnap?.logoUrl) || ""
        : httpOnlyUrl(lineSnap?.logoUrl) || "",
      photoFocus: firstStr(
        certified ? masterSnap?.photoFocus : lineSnap?.photoFocus,
        lineSnap?.photoFocus,
        masterSnap?.photoFocus
      ),
      ...accountFields
    };
    const baseProfile = (card.profileJson as Record<string, unknown> | null) ?? null;
    const profile = buildContactProfile({
      userEmail: certified ? card.user.email : null,
      exportSnap,
      profileJson: baseProfile
    });
    const rawDisplay = firstStr(
      lineSnap?.name,
      lineSnap?.displayName,
      card.displayName,
      exportSnap?.name,
      certified ? card.user.digitalCard?.displayName : "",
      certified ? card.user.legalName : ""
    );
    const rawTitle = firstStr(
      lineSnap?.title,
      card.jobTitle,
      exportSnap?.title,
      certified ? card.user.digitalCard?.titleSnapshot : ""
    );
    const email = firstStr(profile.email, certified ? card.user.email : "");

    if (opts.forPublicOgShare) {
      return {
        status: 200 as const,
        body: {
          matched: true,
          is_verified: card.verificationStatus === "approved",
          vlue_verified_badge: await officialCyanBadgeForUserId(card.user.id),
          source: "business_card",
          userId: card.user.id,
          cardId: card.id,
          kind: card.kind,
          displayName: rawDisplay,
          jobTitle: rawTitle,
          companyName: card.companyName || "",
          email,
          profile,
          website: firstStr(profile.website),
          photoFocus: firstStr(profile.photoFocus, exportSnap?.photoFocus),
          titlePhotoUrl: firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
          noTitlePhoto: Boolean(profile.noTitlePhoto || exportSnap?.noTitlePhoto),
          image_url:
            pickProfileString(profile, ["image_url", "imageUrl", "photo_url", "portrait_url", "photoUrl"]) ||
            firstStr(card.user.digitalCard?.photoUrl),
          voice_url: pickProfileString(profile, ["voice_url", "voiceUrl", "bluevoice_url"]),
          phoneE164: card.phoneE164,
          publicHandle: card.user.publicHandle || "",
          access: {
            isOwner: false,
            isActiveFollower: false,
            isMutualFollow: false,
            isShowcasePrivate: Boolean(card.user.isShowcasePrivate)
          },
          visibility: { phone: true, name: true, org: true, id: true }
        }
      };
    }

    const ctx = await buildViewerAccessContext(viewerId, card.user.id);
    const masked = maskProfileForViewer(card.user, {
      displayName: rawDisplay,
      legalName: card.user.legalName,
      phoneE164: card.phoneE164,
      publicHandle: card.user.publicHandle,
      companyName: card.companyName,
      jobTitle: rawTitle
    }, ctx);

    return {
      status: 200 as const,
      body: {
        matched: true,
        is_verified: card.verificationStatus === "approved",
        vlue_verified_badge: await officialCyanBadgeForUserId(card.user.id),
        source: "business_card",
        userId: card.user.id,
        cardId: card.id,
        kind: card.kind,
        displayName: masked.displayName,
        jobTitle: masked.jobTitle,
        companyName: masked.companyName,
        email,
        profile,
        website: firstStr(profile.website),
        photoFocus: firstStr(profile.photoFocus, exportSnap?.photoFocus),
        titlePhotoUrl: firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
        noTitlePhoto: Boolean(profile.noTitlePhoto || exportSnap?.noTitlePhoto),
        image_url:
          pickProfileString(profile, ["image_url", "imageUrl", "photo_url", "portrait_url", "photoUrl"]) ||
          firstStr(card.user.digitalCard?.photoUrl),
        voice_url: pickProfileString(profile, ["voice_url", "voiceUrl", "bluevoice_url"]),
        phoneE164: masked.phoneE164,
        publicHandle: masked.publicHandle,
        access: masked.access,
        visibility: masked.visibility
      }
    };
  }
  }

  if (billingGate.gate === "unmatched") {
    const directoryHit = await lookupPublicDirectoryByPhone(e164).catch(() => null);
    if (directoryHit) {
      return {
        status: 200 as const,
        body: buildPublicDirectorySafeLookupBody(directoryHit)
      };
    }
    return {
      status: 404 as const,
      body: { matched: false, message: "???????????????." }
    };
  }

  const user = await prisma.user.findFirst({
    where: {
      phoneE164: e164,
      status: { not: "DELETED" },
      NOT: { accountStatus: "suspended" },
      OR: [{ identityVerified: true }, { digitalCard: { isNot: null } }]
    },
    select: {
      ...privacySelect,
      legalName: true,
      publicHandle: true,
      email: true,
      phoneE164: true,
      identityVerified: true,
      businessProfile: { select: { companyName: true, jobTitle: true } },
      digitalCard: {
        select: {
          photoUrl: true,
          logoUrl: true,
          displayName: true,
          titleSnapshot: true,
          membershipTierSnapshot: true
        }
      }
    }
  });

  if (user) {
    const tierSnap = String(user.digitalCard?.membershipTierSnapshot || "").toLowerCase();
    const isPremiumLine = ["paid", "premium", "b2b", "business"].includes(tierSnap);
    const exportSnap = user.digitalCard ? await loadExportSnapLite(user.id) : null;
    const profile = buildContactProfile({
      userEmail: user.email,
      exportSnap,
      profileJson: null
    });
    const liveDisplayName = firstStr(
      exportSnap?.name,
      user.digitalCard?.displayName,
      user.legalName
    );
    const liveJobTitle = firstStr(
      exportSnap?.title,
      user.digitalCard?.titleSnapshot,
      user.businessProfile?.jobTitle
    );
    const email = firstStr(profile.email, user.email);
    const photoOnly =
      (typeof user.digitalCard?.photoUrl === "string" && user.digitalCard.photoUrl.trim()) ||
      exportSnap?.photoUrl ||
      null;
    const logoOnly =
      (typeof user.digitalCard?.logoUrl === "string" && user.digitalCard.logoUrl.trim()) ||
      exportSnap?.logoUrl ||
      null;
    const isCeo = isPlatformCeoHandle(user.publicHandle);
    /* ??????????image_url. CEO ?? ?????VLUE ??. ????????? ??null(????? */
    const imageUrl = photoOnly || (isCeo ? ceoDefaultBrandLogoUrl() : null);
    const logoUrl = logoOnly || (isCeo ? ceoDefaultBrandLogoUrl() : null);

    if (opts.forPublicOgShare) {
      return {
        status: 200 as const,
        body: {
          matched: true,
          is_verified: Boolean(user.identityVerified) || Boolean(user.digitalCard),
          vlue_verified_badge: await officialCyanBadgeForUserId(user.id),
          source: "user_mobile",
          userId: user.id,
          displayName: liveDisplayName,
          publicHandle: user.publicHandle || "",
          jobTitle: liveJobTitle,
          companyName: user.businessProfile?.companyName || "",
          email,
          profile,
          website: firstStr(profile.website),
          photoFocus: firstStr(profile.photoFocus, exportSnap?.photoFocus),
          titlePhotoUrl: firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
          noTitlePhoto: Boolean(profile.noTitlePhoto || exportSnap?.noTitlePhoto),
          digitalCardActive: Boolean(user.digitalCard),
          is_premium_line: isPremiumLine,
          phoneE164: user.phoneE164,
          image_url: imageUrl,
          logo_url: logoUrl,
          voice_url: null as string | null,
          access: {
            isOwner: false,
            isActiveFollower: false,
            isMutualFollow: false,
            isShowcasePrivate: Boolean(user.isShowcasePrivate)
          },
          visibility: { phone: true, name: true, org: true, id: true }
        }
      };
    }

    const ctx = await buildViewerAccessContext(viewerId, user.id);
    const masked = maskProfileForViewer(user, {
      displayName: liveDisplayName,
      legalName: user.legalName,
      phoneE164: user.phoneE164,
      publicHandle: user.publicHandle,
      companyName: user.businessProfile?.companyName,
      jobTitle: liveJobTitle
    }, ctx);

    return {
      status: 200 as const,
      body: {
        matched: true,
        is_verified: Boolean(user.identityVerified) || Boolean(user.digitalCard),
        vlue_verified_badge: await officialCyanBadgeForUserId(user.id),
        source: "user_mobile",
        userId: user.id,
        displayName: masked.displayName,
        publicHandle: masked.publicHandle,
        jobTitle: masked.jobTitle,
        companyName: masked.companyName,
        email,
        profile,
        website: firstStr(profile.website),
        photoFocus: firstStr(profile.photoFocus, exportSnap?.photoFocus),
        titlePhotoUrl: firstStr(profile.titlePhotoUrl, exportSnap?.titlePhotoUrl),
        noTitlePhoto: Boolean(profile.noTitlePhoto || exportSnap?.noTitlePhoto),
        digitalCardActive: Boolean(user.digitalCard),
        is_premium_line: isPremiumLine,
        phoneE164: masked.phoneE164,
        image_url: imageUrl,
        logo_url: logoUrl,
        voice_url: null as string | null,
        access: masked.access,
        visibility: masked.visibility
      }
    };
  }

  /* 비회원 일반 조회 — 디렉터리 히트면 안심 프로필 반환 */
  const directoryHit = await lookupPublicDirectoryByPhone(e164).catch(() => null);
  if (directoryHit) {
    return {
      status: 200 as const,
      body: buildPublicDirectorySafeLookupBody(directoryHit)
    };
  }

  return {
    status: 404 as const,
    body: { matched: false, message: "???????????????." }
  };
}
