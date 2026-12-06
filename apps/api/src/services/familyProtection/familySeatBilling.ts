import { randomBytes } from "node:crypto";
import { prisma } from "../../db/client.js";
import { familyProtectionDb } from "../../db/familyProtectionDb.js";
import {
  FAMILY_SEAT_REMAINING_DAYS_THRESHOLD,
  MAX_FAMILY_MEMBERS,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  quoteCombinedPersonalBillingKrw,
  quoteFamilyAddonChargeKrw
} from "@vlue/shared";
import { getPortoneV2Payment } from "../../integrations/portone/portoneV2Client.js";
import { sendFamilyProtectionPush } from "../fcmNotificationService.js";
import { ssePublish } from "../../realtime/sseHub.js";
import { canRegisterFamilyMembers } from "./familyProtectionPaidGate.js";
import { getFamilyProtectionSlots } from "./familyProtectionSlots.js";
import { createProtectionLink } from "./familyProtectionEngine.js";

function startOfUtcDay(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function daysBetween(a: Date, b: Date): number {
  const ms = startOfUtcDay(b).getTime() - startOfUtcDay(a).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}

export type FamilySeatPreview = {
  remainingDays: number;
  nextBillingDate: string | null;
  threshold: number;
  mode: "immediate_confirm" | "near_renewal_choice";
  messageKo: string;
  seatCount: number;
  immediateChargeKrw: number;
  nextCombinedKrw: number;
  personalDccKrw: number;
  perMemberKrw: number;
};

export async function previewFamilySeatPurchase(
  userId: string,
  seatCount: number
): Promise<FamilySeatPreview> {
  const n = Math.max(1, Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(seatCount) || 1)));
  const paid = await canRegisterFamilyMembers(userId);
  if (!paid.ok) {
    throw Object.assign(new Error("개인 DCC 구독 후 가족보호 옵션을 추가할 수 있습니다."), {
      code: "FAMILY_REQUIRES_PERSONAL_DCC"
    });
  }

  const sub = await prisma.userSubscription.findFirst({
    where: { userId, status: "active" },
    orderBy: { updatedAt: "desc" },
    select: {
      nextChargeAt: true,
      activeFamilySeatCount: true,
      amountKrw: true
    } as any
  });

  const settings = await familyProtectionDb.familyProtectionSettings.findUnique({
    where: { userId },
    select: { activeFamilySlots: true } as any
  }).catch(() => null);

  const currentActive = Math.max(
    Number((sub as any)?.activeFamilySeatCount) || 0,
    Number((settings as any)?.activeFamilySlots) || 0
  );
  if (currentActive + n > MAX_FAMILY_MEMBERS) {
    throw Object.assign(
      new Error(`가족보호 대상자는 최대 ${MAX_FAMILY_MEMBERS}명까지입니다.`),
      { code: "FAMILY_SLOT_MAX" }
    );
  }

  const nextBillingDate = (sub as any)?.nextChargeAt
    ? new Date((sub as any).nextChargeAt)
    : null;
  const remainingDays = nextBillingDate ? daysBetween(new Date(), nextBillingDate) : 30;
  const immediateChargeKrw = quoteFamilyAddonChargeKrw(n);
  const nextCombinedKrw = quoteCombinedPersonalBillingKrw(currentActive + n);
  const threshold = FAMILY_SEAT_REMAINING_DAYS_THRESHOLD;
  const nextLabel = nextBillingDate
    ? nextBillingDate.toISOString().slice(0, 10)
    : "다음 결제일";

  if (remainingDays >= threshold) {
    return {
      remainingDays,
      nextBillingDate: nextBillingDate ? nextBillingDate.toISOString() : null,
      threshold,
      mode: "immediate_confirm",
      messageKo: `다음 정기결제일까지 ${remainingDays}일 남았습니다. 지금 추가 시 ${PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW.toLocaleString("ko-KR")}원(1인 기준)이 즉시 결제되며, 다음 결제일부터 합산 청구됩니다. 계속 진행하시겠습니까?`,
      seatCount: n,
      immediateChargeKrw,
      nextCombinedKrw,
      personalDccKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
      perMemberKrw: PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW
    };
  }

  return {
    remainingDays,
    nextBillingDate: nextBillingDate ? nextBillingDate.toISOString() : null,
    threshold,
    mode: "near_renewal_choice",
    messageKo: `다음 정기결제일이 ${remainingDays}일 남았습니다. 지금 결제 시 ${remainingDays}일 이용 후 정기결제일에 다시 합산 청구됩니다. 다음 결제일(${nextLabel})에 맞춰 추가하시겠습니까?`,
    seatCount: n,
    immediateChargeKrw,
    nextCombinedKrw,
    personalDccKrw: PRICE_PERSONAL_DCC_MONTHLY_KRW,
    perMemberKrw: PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW
  };
}

export async function upsertSeatCounts(
  userId: string,
  patch: { activeDelta?: number; scheduledDelta?: number; setActive?: number; setScheduled?: number }
) {
  const slots = await getFamilyProtectionSlots(userId);
  const nextActive =
    patch.setActive != null
      ? patch.setActive
      : Math.min(MAX_FAMILY_MEMBERS, slots.activeFamilySlots + (patch.activeDelta || 0));
  const nextScheduled =
    patch.setScheduled != null
      ? patch.setScheduled
      : Math.min(MAX_FAMILY_MEMBERS, slots.scheduledFamilySlots + (patch.scheduledDelta || 0));
  const nextBillingAmountKrw = quoteCombinedPersonalBillingKrw(nextActive + nextScheduled);

  await familyProtectionDb.familyProtectionSettings.upsert({
    where: { userId },
    create: {
      userId,
      activeFamilySlots: nextActive,
      scheduledFamilySlots: nextScheduled,
      nextBillingAmountKrw
    } as any,
    update: {
      activeFamilySlots: nextActive,
      scheduledFamilySlots: nextScheduled,
      nextBillingAmountKrw
    } as any
  });

  await prisma.userSubscription.updateMany({
    where: { userId, status: "active" },
    data: {
      activeFamilySeatCount: nextActive,
      scheduledFamilySeatCount: nextScheduled,
      nextBillingAmountKrw
    } as any
  });

  return { nextActive, nextScheduled, nextBillingAmountKrw };
}

/** PortOne 단건 승인 검증 — 금액 = 인원 × 700 */
export async function assertFamilySeatOneTimePayment(
  userId: string,
  seatCount: number,
  paymentId: string
) {
  const n = Math.max(1, Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(seatCount) || 1)));
  const expected = quoteFamilyAddonChargeKrw(n);
  const pid = String(paymentId || "").trim();
  if (!pid) {
    if (process.env.FAMILY_SEAT_DEV_BYPASS === "1" || process.env.NODE_ENV === "development") {
      return { expected, bypassed: true as const };
    }
    throw Object.assign(new Error("가족보호 옵션 결제(paymentId)가 필요합니다."), {
      code: "FAMILY_SEAT_PAYMENT_REQUIRED"
    });
  }

  const existing = await prisma.subscriptionPayment.findUnique({
    where: { merchantUid: pid },
    select: { status: true, userId: true, amountKrw: true }
  });
  if (existing?.status === "paid") {
    if (existing.userId !== userId) {
      throw Object.assign(new Error("다른 계정의 결제 건입니다."), {
        code: "FAMILY_SEAT_PAYMENT_FOREIGN"
      });
    }
    if (Math.floor(Number(existing.amountKrw) || 0) !== expected) {
      throw Object.assign(
        new Error(`결제 금액 불일치 (expected=${expected}).`),
        { code: "FAMILY_SEAT_AMOUNT_MISMATCH" }
      );
    }
    return { expected, reused: true as const };
  }

  const payment = await getPortoneV2Payment(pid);
  const amountTotal = Math.floor(Number(payment.amount?.total ?? NaN));
  const status = String(payment.status || "");
  if (status !== "PAID" && status !== "VIRTUAL_ACCOUNT_ISSUED") {
    throw Object.assign(new Error(`결제가 완료되지 않았습니다. status=${status || "UNKNOWN"}`), {
      code: "FAMILY_SEAT_PAYMENT_PENDING"
    });
  }
  if (amountTotal !== expected) {
    throw Object.assign(
      new Error(`결제 금액 불일치 (expected=${expected}, paid=${amountTotal}).`),
      { code: "FAMILY_SEAT_AMOUNT_MISMATCH" }
    );
  }

  const customerUid = `user_v2_${String(userId).replace(/-/g, "").slice(0, 40)}`;
  await prisma.subscriptionPayment.upsert({
    where: { merchantUid: pid },
    create: {
      userId,
      merchantUid: pid,
      impUid: pid,
      customerUid,
      amountKrw: expected,
      status: status === "PAID" ? "paid" : "pending",
      portoneStatus: status,
      paidAt: status === "PAID" ? new Date(payment.paidAt || Date.now()) : null,
      rawResponse: payment as any
    },
    update: {
      status: status === "PAID" ? "paid" : "pending",
      portoneStatus: status,
      amountKrw: expected,
      paidAt: status === "PAID" ? new Date(payment.paidAt || Date.now()) : null,
      rawResponse: payment as any
    }
  });

  return { expected, reused: false as const };
}

/** 즉시 결제 승인 후 슬롯 오픈 (PortOne 단건 완료 콜백에서 호출) */
export async function activateFamilySeatsAfterPayment(
  userId: string,
  seatCount: number,
  paymentId?: string
) {
  const n = Math.max(1, Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(seatCount) || 1)));
  await assertFamilySeatOneTimePayment(userId, n, String(paymentId || ""));
  return upsertSeatCounts(userId, { activeDelta: n });
}

/** 다음 결제일 예약 추가 */
export async function scheduleFamilySeats(userId: string, seatCount: number) {
  const n = Math.max(1, Math.min(MAX_FAMILY_MEMBERS, Math.floor(Number(seatCount) || 1)));
  const paid = await canRegisterFamilyMembers(userId);
  if (!paid.ok) {
    throw Object.assign(new Error("개인 DCC 구독이 필요합니다."), {
      code: "FAMILY_REQUIRES_PERSONAL_DCC"
    });
  }
  return upsertSeatCounts(userId, { scheduledDelta: n });
}

/** 정기결제 시 예약 슬롯 → 활성 합산 */
export async function applyScheduledFamilySeatsOnRenewal(userId: string) {
  const slots = await getFamilyProtectionSlots(userId);
  if (!slots.scheduledFamilySlots) {
    const amount = quoteCombinedPersonalBillingKrw(slots.activeFamilySlots);
    await prisma.userSubscription.updateMany({
      where: { userId, status: "active" },
      data: { nextBillingAmountKrw: amount } as any
    });
    return { active: slots.activeFamilySlots, scheduled: 0, amountKrw: amount };
  }
  const merged = Math.min(
    MAX_FAMILY_MEMBERS,
    slots.activeFamilySlots + slots.scheduledFamilySlots
  );
  const result = await upsertSeatCounts(userId, {
    setActive: merged,
    setScheduled: 0
  });
  return {
    active: result.nextActive,
    scheduled: 0,
    amountKrw: result.nextBillingAmountKrw
  };
}

export type FamilyInviteDraft = {
  name: string;
  phone: string;
};

function normalizePhoneDigits(raw: string): string {
  return String(raw || "").replace(/\D/g, "");
}

/** 등록 슬롯별 회원/비회원 분기 + 초대 생성 */
export async function createFamilyInvitesAfterSeats(
  guardianUserId: string,
  drafts: FamilyInviteDraft[]
) {
  const slots = await getFamilyProtectionSlots(guardianUserId);
  if (drafts.length > slots.activeFamilySlots) {
    throw Object.assign(new Error("결제된 가족보호 슬롯보다 많은 인원입니다."), {
      code: "FAMILY_SLOT_NEEDS_PAYMENT"
    });
  }

  const results: Array<{
    name: string;
    phone: string;
    isVlueMember: boolean;
    memberUserId: string | null;
    inviteToken: string | null;
    familyGuardUrl: string | null;
    notifyChannel: "app_push" | "kakao_share_link";
  }> = [];

  for (const draft of drafts.slice(0, MAX_FAMILY_MEMBERS)) {
    const digits = normalizePhoneDigits(draft.phone);
    if (digits.length < 10) continue;
    const phoneE164 = digits.startsWith("82") ? `+${digits}` : `+82${digits.replace(/^0/, "")}`;

    const member = await prisma.user.findFirst({
      where: {
        OR: [
          { phoneE164: phoneE164 },
          { phoneE164: digits },
          { phoneE164: { endsWith: digits.slice(-10) } }
        ]
      },
      select: { id: true }
    });

    if (member) {
      const linkResult = await createProtectionLink(
        guardianUserId,
        draft.phone,
        "relative"
      ).catch((err) => {
        console.warn("[family-seat] member_invite_failed", err);
        return null;
      });

      if (linkResult && !("error" in linkResult && linkResult.error)) {
        /* createProtectionLink 가 이미 인앱 알림·FCM 전송 */
      } else {
        const inviteTitle = "가족보호 초대";
        const inviteBody = `${draft.name || "가족"}님을 가족보호로 초대했습니다. 앱에서 수락해 주세요.`;
        await prisma.ownerNotification
          .create({
            data: {
              ownerUserId: member.id,
              actorUserId: guardianUserId,
              title: inviteTitle,
              body: inviteBody,
              payloadJson: {
                kind: "family_invite",
                guardianUserId,
                actions: ["accept", "reject"]
              }
            }
          })
          .catch(() => undefined);
        ssePublish(member.id, {
          type: "vlue-family-protection-invite",
          guardianUserId,
          title: inviteTitle,
          body: inviteBody
        });
        void sendFamilyProtectionPush(member.id, inviteTitle, inviteBody, {
          type: "vlue-family-protection-invite",
          guardianUserId
        });
      }

      results.push({
        name: draft.name,
        phone: draft.phone,
        isVlueMember: true,
        memberUserId: member.id,
        inviteToken: null,
        familyGuardUrl: null,
        notifyChannel: "app_push"
      });
      continue;
    }

    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 86_400_000);
    await prisma.$executeRawUnsafe(
      `INSERT INTO family_guard_invites
        (id, guardian_user_id, token, invitee_name, invitee_phone_e164, is_vlue_member, expires_at, created_at, updated_at)
       VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, false, $5::timestamptz, NOW(), NOW())
       ON CONFLICT (token) DO NOTHING`,
      guardianUserId,
      token,
      String(draft.name || "").slice(0, 80),
      phoneE164,
      expiresAt.toISOString()
    );

    results.push({
      name: draft.name,
      phone: draft.phone,
      isVlueMember: false,
      memberUserId: null,
      inviteToken: token,
      familyGuardUrl: `https://www.vlue.kr/family-guard/${token}`,
      notifyChannel: "kakao_share_link"
    });
  }

  return { invites: results, slots };
}
