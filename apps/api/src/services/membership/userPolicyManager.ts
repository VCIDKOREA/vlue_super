import {
  hasCurrentSelfPaidEntitlement,
  resolveCurrentFamilyBeneficiary
} from "./paidEntitlementDb.js";
import { prisma } from "../../db/client.js";

export type UserPolicyTier = "free" | "family" | "paid" | "official";

export type UserPolicySnapshot = {
  tier: UserPolicyTier;
  dccEnabled: boolean;
  cyanBadgeActive: boolean;
  familyHostInviteLimit: number;
  familyWardBenefits: boolean;
  showcaseSlotLimit: number;
  bgmTrackLimit: number;
  /** 쇼케이스/BGM 해금에 보상형 광고 필요 */
  rewardedAdsRequired: boolean;
  /** 띠배너(구글) 광고 노출 — 유료·공식도 true */
  stripBannerAds: boolean;
  /** 공식 계정 전용 커스텀 띠배너·외부 링크 */
  customStripBanner: boolean;
  externalLinkBanner: boolean;
  officialBadge: boolean;
  isDccAddon: boolean;
  isOfficialOrg: boolean;
  periodExpiryNoticeKo: string;
};

const EXPIRY_NOTICE = "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다";

async function loadSubscriptionFlags(userId: string): Promise<{
  isDccAddon: boolean;
  isOfficialOrg: boolean;
  adminCompApproved: boolean;
}> {
  try {
    const sub = (await prisma.userSubscription.findFirst({
      where: { userId, status: "active" },
      orderBy: { updatedAt: "desc" }
    })) as Record<string, unknown> | null;
    if (!sub) {
      return { isDccAddon: false, isOfficialOrg: false, adminCompApproved: false };
    }
    const amount = Number(sub.amountKrw) || 0;
    const adminCompApproved = Boolean(sub.adminCompApproved);
    const isOfficialOrg =
      Boolean(sub.isOfficialOrg) || amount === 14100 || adminCompApproved;
    const isDccAddon =
      Boolean(sub.isDccAddon) ||
      amount === 1100 ||
      amount === 3300 ||
      isOfficialOrg;
    return { isDccAddon, isOfficialOrg, adminCompApproved };
  } catch {
    return { isDccAddon: false, isOfficialOrg: false, adminCompApproved: false };
  }
}

/**
 * 수익화·회원 혜택의 단일 서버 SoT.
 * 정식 출시: 무료 / 개인유료(2,200) / +DCC(1,100) / 공식(14,100)
 */
export async function resolveUserPolicy(userId: string): Promise<UserPolicySnapshot> {
  const flags = await loadSubscriptionFlags(userId);
  const selfPaid = await hasCurrentSelfPaidEntitlement(userId);

  if (selfPaid && flags.isOfficialOrg) {
    return {
      tier: "official",
      dccEnabled: true,
      cyanBadgeActive: true,
      familyHostInviteLimit: 3,
      familyWardBenefits: false,
      showcaseSlotLimit: 5,
      bgmTrackLimit: 5,
      rewardedAdsRequired: false,
      stripBannerAds: true,
      customStripBanner: true,
      externalLinkBanner: true,
      officialBadge: true,
      isDccAddon: true,
      isOfficialOrg: true,
      periodExpiryNoticeKo: EXPIRY_NOTICE
    };
  }

  if (selfPaid) {
    const dcc = flags.isDccAddon;
    return {
      tier: "paid",
      dccEnabled: dcc,
      cyanBadgeActive: true,
      familyHostInviteLimit: 3,
      familyWardBenefits: false,
      showcaseSlotLimit: 5,
      bgmTrackLimit: 5,
      rewardedAdsRequired: false,
      stripBannerAds: true,
      customStripBanner: false,
      externalLinkBanner: false,
      officialBadge: false,
      isDccAddon: dcc,
      isOfficialOrg: false,
      periodExpiryNoticeKo: EXPIRY_NOTICE
    };
  }

  const family = await resolveCurrentFamilyBeneficiary(userId);
  if (family.active) {
    return {
      tier: "family",
      dccEnabled: false,
      cyanBadgeActive: true,
      familyHostInviteLimit: 0,
      familyWardBenefits: true,
      showcaseSlotLimit: 5,
      bgmTrackLimit: 5,
      rewardedAdsRequired: false,
      stripBannerAds: true,
      customStripBanner: false,
      externalLinkBanner: false,
      officialBadge: false,
      isDccAddon: false,
      isOfficialOrg: false,
      periodExpiryNoticeKo: EXPIRY_NOTICE
    };
  }

  return {
    tier: "free",
    dccEnabled: false,
    cyanBadgeActive: false,
    familyHostInviteLimit: 0,
    familyWardBenefits: false,
    showcaseSlotLimit: 1,
    bgmTrackLimit: 1,
    rewardedAdsRequired: true,
    stripBannerAds: true,
    customStripBanner: false,
    externalLinkBanner: false,
    officialBadge: false,
    isDccAddon: false,
    isOfficialOrg: false,
    periodExpiryNoticeKo: EXPIRY_NOTICE
  };
}
