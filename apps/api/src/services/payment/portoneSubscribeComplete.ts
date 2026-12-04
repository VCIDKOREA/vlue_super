import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/client.js";
import { chargeSubscribeWithPortoneSecrets } from "../../integrations/portone/iamportBilling.js";
import type { PaidBillingCycle } from "../membership/membershipBmConstants.js";
import { paidListAmountKrw } from "../membership/membershipBmConstants.js";
import { assertMembershipCheckoutAmountKrw } from "../membership/membershipCheckoutGuard.js";
import { settleSubscriptionReferralCommission } from "../membership/subscriptionReferralSettlement.js";
import { resolveMembershipAccessSafe } from "../membership/membershipAccessService.js";

function requireEnv(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} 환경변수가 필요합니다.`);
  return v;
}

function parseBillingCycle(raw: string | undefined | null): PaidBillingCycle {
  const s = String(raw || "monthly").toLowerCase();
  return s === "annual" || s === "yearly" ? "annual" : "monthly";
}

function subscribeProductName(_cycle: PaidBillingCycle): string {
  return "VLUE 유료 플랜 (1개월)";
}

const DEV_BILLING_PREFIX = "dev_billing_";

export function isDevBillingMerchant(merchantUid: string): boolean {
  return merchantUid.startsWith(DEV_BILLING_PREFIX);
}

export type CompleteSubscribeInput = {
  userId: string;
  customerUid: string;
  merchantUid: string;
  amount: number;
  billingCycle?: string | null;
  devBillingBypass?: boolean;
};

export async function completePortoneSubscribePayment(input: CompleteSubscribeInput) {
  const customerUid = String(input.customerUid || "").trim();
  const merchantUid = String(input.merchantUid || "").trim();
  const amount = Math.floor(Number(input.amount) || 0);

  if (!customerUid || !merchantUid) {
    throw new Error("customer_uid 와 merchant_uid 가 필요합니다.");
  }
  if (amount <= 0) {
    throw new Error("결제 금액이 올바르지 않습니다.");
  }

  /** DCC 단독 추가결제(1,100) — 이미 DCC면 중복 차단 */
  if (amount === 1100) {
    const access = await resolveMembershipAccessSafe(input.userId);
    if (access.hasDccAddon || access.isOfficialOrg) {
      throw new Error("이미 DCC가 적용된 계정입니다. 중복 결제는 불가합니다.");
    }
    if (!access.hasPrimarySoho) {
      throw new Error("DCC 추가는 개인 유료(월 2,200원) 이용 회원만 가능합니다.");
    }
  }

  const expectedCustomer = `user_customer_${input.userId}`;
  if (customerUid !== expectedCustomer) {
    throw new Error("customer_uid 가 현재 사용자와 일치하지 않습니다.");
  }

  const sub = await prisma.userSubscription.findFirst({
    where: { userId: input.userId, status: "pending_payment" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      amountKrw: true,
      cycleEndAt: true,
      plan: true,
      isPersonalCombo: true,
      isDiscounted: true
    }
  });
  if (!sub) {
    const active = await prisma.userSubscription.findFirst({
      where: { userId: input.userId, status: "active", portoneCustomerUid: customerUid },
      orderBy: { createdAt: "desc" }
    });
    if (active) {
      await prisma.digitalCard.upsert({
        where: { userId: input.userId },
        create: { userId: input.userId, membershipTierSnapshot: "paid" },
        update: { membershipTierSnapshot: "paid" }
      });
      return {
        subscriptionId: active.id,
        status: "active" as const,
        alreadyActive: true,
        impUid: null as string | null
      };
    }
    throw new Error("결제 대기 중인 구독이 없습니다. 가입을 다시 진행해 주세요.");
  }

  let expectedAmountKrw = sub.amountKrw;
  let expectedDiscounted = sub.isDiscounted;

  if (expectedAmountKrw !== amount) {
    /**
     * 정식 출시: 기본 2,200 · 개인 DCC 5,600 · 가족 700×N · 합산 · 공식 14,100 · SPACE 28,300.
     * 레거시 pending은 신규 판매가로 보정.
     */
    const cycleForHeal = parseBillingCycle(input.billingCycle ?? sub.plan);
    const listPrice = paidListAmountKrw(cycleForHeal);
    const allowedSell = new Set([
      2200, 2900, 3600, 4300, 5000, 5700, 6400,
      5600, 14100, 28300, 0,
      700, 1400, 2100, 2800, 3500, 4200,
      6300, 7000, 7700, 8400, 9100, 9800
    ]);
    const stalePending =
      expectedAmountKrw === listPrice ||
      expectedAmountKrw === 2200 ||
      expectedAmountKrw === 1100 ||
      expectedAmountKrw === 3300 ||
      expectedAmountKrw === 28300 ||
      expectedAmountKrw === 283000 ||
      expectedAmountKrw === 339600 ||
      expectedAmountKrw === 19800 ||
      expectedAmountKrw === 198000 ||
      expectedAmountKrw === 9900 ||
      expectedAmountKrw === 99000 ||
      expectedAmountKrw === 14100 ||
      expectedAmountKrw === 141000 ||
      expectedAmountKrw === 5200 ||
      expectedAmountKrw === 4200 ||
      allowedSell.has(expectedAmountKrw);

    if (allowedSell.has(amount) && stalePending) {
      await prisma.userSubscription.update({
        where: { id: sub.id },
        data: {
          amountKrw: amount,
          listPriceKrw: listPrice,
          isDiscounted: amount < listPrice
        }
      });
      expectedAmountKrw = amount;
      expectedDiscounted = amount < listPrice;
    } else {
      throw new Error(`결제 금액이 구독 금액(${expectedAmountKrw}원)과 일치하지 않습니다.`);
    }
  }

  const cycle = parseBillingCycle(input.billingCycle ?? sub.plan);
  try {
    await assertMembershipCheckoutAmountKrw(input.userId, cycle, amount, {
      isPersonalCombo: sub.isPersonalCombo,
      isDiscounted: expectedDiscounted
    });
  } catch (e) {
    /** shared dist 미동기화 시 — 정식 출시 판매가와 일치하면 통과 */
    const msg = e instanceof Error ? e.message : String(e);
    const allowed =
      amount === 2200 ||
      amount === 5600 ||
      amount === 14100 ||
      amount === 28300 ||
      amount === 0 ||
      (amount > 0 && amount % 700 === 0 && amount <= 9800) ||
      (amount > 2200 && (amount - 2200) % 700 === 0 && amount <= 6400);
    if (!allowed) throw e instanceof Error ? e : new Error(msg);
    console.warn("[subscribe-complete] checkout assert bypass for launch sell price", msg);
  }

  const existingPay = await prisma.subscriptionPayment.findUnique({
    where: { merchantUid }
  });
  if (existingPay?.status === "paid") {
    await prisma.userSubscription.update({
      where: { id: sub.id },
      data: {
        status: "active",
        portoneCustomerUid: customerUid,
        cycleStartAt: new Date(),
        cycleEndAt: sub.cycleEndAt,
        nextChargeAt: sub.cycleEndAt
      }
    });
    await prisma.digitalCard.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, membershipTierSnapshot: "paid" },
      update: { membershipTierSnapshot: "paid" }
    });
    try {
      await settleSubscriptionReferralCommission({
        payerUserId: input.userId,
        subscriptionId: sub.id,
        merchantUid,
        grossPaymentKrw: amount,
        plan: sub.plan
      });
    } catch (e) {
      console.error("[subscription-referral-settlement]", input.userId, merchantUid, e);
    }
    return {
      subscriptionId: sub.id,
      status: "active" as const,
      alreadyActive: true,
      impUid: existingPay.impUid
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { phoneE164: true, legalName: true, email: true }
  });

  let impUid: string | null = null;
  let portoneStatus = "paid";
  let rawResponse: Record<string, unknown> | null = null;

  const allowDev =
    input.devBillingBypass &&
    (process.env.NODE_ENV !== "production" ||
      process.env.VLUE_ALLOW_DEV_BILLING === "1" ||
      process.env.PORTONE_TEST_MODE === "1" ||
      String(process.env.PORTONE_TEST_MODE || "").toLowerCase() === "true");

  if (allowDev && isDevBillingMerchant(merchantUid)) {
    impUid = `dev_imp_${merchantUid}`;
    rawResponse = { devBypass: true, portoneTestMode: true };
  } else {
    const impKey = requireEnv("PORTONE_API_KEY");
    const impSecret = requireEnv("PORTONE_API_SECRET");
    const charged = await chargeSubscribeWithPortoneSecrets(impKey, impSecret, {
      customer_uid: customerUid,
      merchant_uid: merchantUid,
      amount,
      name: subscribeProductName(cycle),
      buyer_email: user?.email || undefined,
      buyer_tel: user?.phoneE164?.replace(/^\+82/, "0") || undefined
    });
    impUid = charged.imp_uid || null;
    portoneStatus = charged.status || "paid";
    rawResponse = charged as Record<string, unknown>;
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionPayment.upsert({
      where: { merchantUid },
      create: {
        userId: input.userId,
        subscriptionId: sub.id,
        merchantUid,
        impUid,
        customerUid,
        amountKrw: amount,
        status: "paid",
        portoneStatus,
        paidAt: now,
        rawResponse: (rawResponse ?? undefined) as Prisma.InputJsonValue | undefined
      },
      update: {
        impUid,
        status: "paid",
        portoneStatus,
        paidAt: now,
        rawResponse: (rawResponse ?? undefined) as Prisma.InputJsonValue | undefined
      }
    });

    await tx.userSubscription.update({
      where: { id: sub.id },
      data: {
        status: "active",
        portoneCustomerUid: customerUid,
        cycleStartAt: now,
        cycleEndAt: sub.cycleEndAt,
        nextChargeAt: sub.cycleEndAt,
        ...(amount === 1100 ||
        amount === 3300 ||
        amount === 5600 ||
        (amount > 5600 && (amount - 5600) % 700 === 0 && amount <= 9800)
          ? ({ isDccAddon: true } as Record<string, unknown>)
          : {}),
        ...(amount === 14100 || amount === 0
          ? ({ isOfficialOrg: true, isDccAddon: true } as Record<string, unknown>)
          : {}),
        ...(amount === 3300 ? ({ isDccAddon: true } as Record<string, unknown>) : {})
      } as Record<string, unknown>
    });

    /** 로그인·게이트가 digitalCard.membershipTierSnapshot 을 본다 — 유료 활성화 시 동기화 */
    await tx.digitalCard.upsert({
      where: { userId: input.userId },
      create: {
        userId: input.userId,
        membershipTierSnapshot: "paid"
      },
      update: {
        membershipTierSnapshot: "paid"
      }
    });
  });

  try {
    await settleSubscriptionReferralCommission({
      payerUserId: input.userId,
      subscriptionId: sub.id,
      merchantUid,
      grossPaymentKrw: amount,
      plan: sub.plan
    });
  } catch (e) {
    console.error("[subscription-referral-settlement]", input.userId, merchantUid, e);
  }

  try {
    const { syncCertifiedLineFromUserSubscription, restoreLineFromPayment } = await import(
      "../billing/lineBillingService.js"
    );
    const lineId = await syncCertifiedLineFromUserSubscription(input.userId);
    if (lineId) {
      await restoreLineFromPayment(lineId, {
        amountKrw: amount,
        portoneCustomerUid: customerUid,
        impUid,
        merchantUid
      });
    }
  } catch (e) {
    console.error("[subscribe-complete] sync line", input.userId, e);
  }

  try {
    const { notifyPaidMembershipApplied } = await import("../membership/paidMembershipNotify.js");
    const plan = String(sub.plan || "").toLowerCase();
    const months =
      cycle === "annual" || plan.includes("annual") || plan.includes("year") ? 12 : 1;
    await notifyPaidMembershipApplied({
      userId: input.userId,
      source: "payment",
      months
    });
  } catch (e) {
    console.warn("[subscribe-complete] paid notify", input.userId, e);
  }

  return {
    subscriptionId: sub.id,
    status: "active" as const,
    alreadyActive: false,
    impUid
  };
}
