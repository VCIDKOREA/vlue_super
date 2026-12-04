/**
 * 멤버십 구독 결제 — 포트원 V2(KPN/KCP) 결제창.
 * 정식 출시: 월간만. 금액 — 5,600 / 700×N / 14,100 / 28,300.
 */
import { defaultPortoneV2RedirectUrl, requestPortoneV2Payment } from "./portoneV2Payment.js";
import { getPortoneV2ChannelKey, getPortoneV2StoreId } from "./portoneV2Env.js";
import { resolveAuthValidityPeriod, writeMembershipBillingMeta } from "./authValidityPeriod.js";
import { clearPendingPayment } from "./postSignupPayment.js";

const PENDING_KEY = "vlue_v2_pay_membership";

/**
 * @param {object} [opts]
 * @param {string} [opts.kind]
 * @param {string} [opts.tier]
 * @param {boolean} [opts.withDccAddon]
 */
export function membershipOrderName(opts = {}) {
  const kind = String(opts.kind || opts.tier || "paid").toLowerCase();
  const cycleLabel = "1개월";

  switch (kind) {
    case "official_org":
    case "b2b":
    case "b2b_admin":
      return `VLUE 공식계정 (${cycleLabel})`;
    case "family_addon":
      return `VLUE 가족보호 옵션 (${cycleLabel})`;
    case "space_world":
      return `VLUE SPACE WORLD 입점 (${cycleLabel})`;
    case "personal_dcc":
    case "personal_dcc_with_family":
    case "dcc_addon":
    case "extension_line":
    case "personal_paid_with_dcc":
      return `VLUE 개인 DCC (${cycleLabel})`;
    case "personal_paid":
    case "paid":
    default:
      return `VLUE 개인 DCC (${cycleLabel})`;
  }
}

/**
 * @param {object} opts
 * @param {"paid"|"b2b"} opts.tier
 * @param {string} [opts.kind]
 * @param {number} opts.amount
 * @param {"monthly"|"annual"} [opts.billingCycle] — 항상 monthly로 강제
 * @param {boolean} [opts.withDccAddon]
 * @param {string|null} [opts.referralCode]
 */
export async function openPaymentGateway({
  tier,
  kind,
  amount,
  billingCycle = "monthly",
  withDccAddon = false,
  referralCode = null
}) {
  if (!getPortoneV2StoreId() || !getPortoneV2ChannelKey()) {
    throw new Error("결제 설정(Store/Channel)이 없습니다. 웹 배포 환경변수를 확인해 주세요.");
  }

  const amountKrw = Math.max(0, Math.floor(Number(amount) || 0));
  const allowed = new Set([
    5600, 14100, 28300, 0,
    700, 1400, 2100, 2800, 3500, 4200,
    6300, 7000, 7700, 8400, 9100, 9800
  ]);
  if (!allowed.has(amountKrw)) {
    throw new Error(`허용되지 않은 결제 금액입니다: ${amountKrw.toLocaleString("ko-KR")}원`);
  }
  if (amountKrw === 0) {
    throw new Error("결제 금액이 0원입니다. 무상 지원 계정은 별도 결제가 필요 없습니다.");
  }

  let productKind = String(kind || tier || "personal_dcc").toLowerCase();
  if (amountKrw === 28300) productKind = "space_world";
  else if (amountKrw === 5600) productKind = "personal_dcc";
  else if (amountKrw > 0 && amountKrw % 700 === 0 && amountKrw <= 4200) productKind = "family_addon";
  else if (amountKrw >= 6300 && amountKrw <= 9800 && (amountKrw - 5600) % 700 === 0)
    productKind = "personal_dcc_with_family";
  else if (amountKrw === 14100) productKind = "official_org";

  const includesDcc =
    Boolean(withDccAddon) ||
    productKind === "dcc_addon" ||
    productKind === "personal_paid_with_dcc" ||
    productKind === "official_org";

  const membershipTier =
    tier === "b2b" || productKind === "official_org" || productKind === "b2b" || productKind === "b2b_admin"
      ? "b2b"
      : "paid";
  const cycle = "monthly";
  void billingCycle;

  const orderName = membershipOrderName({
    kind: productKind,
    withDccAddon: includesDcc && productKind !== "dcc_addon"
  });
  const pending = {
    tier: membershipTier,
    kind: productKind,
    billingCycle: cycle,
    referralCode,
    amount: amountKrw,
    orderName,
    withDccAddon: includesDcc,
    isOfficialOrg: productKind === "official_org"
  };
  try {
    sessionStorage.setItem("vlue_v2_pay_amount", String(amountKrw));
    sessionStorage.setItem("vlue_v2_pay_order_name", orderName);
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    /* ignore */
  }

  const result = await requestPortoneV2Payment({
    orderName,
    goods_name: orderName,
    good_name: orderName,
    totalAmount: amountKrw,
    payMethod: "CARD",
    redirectUrl: defaultPortoneV2RedirectUrl(),
    period: "구매일로부터 1개월",
    service_period: "구매일로부터 1개월",
    servicePeriod: "구매일로부터 1개월",
    offerPeriod: { interval: "1m" },
    bypass: {
      kcp_v2: {
        good_expr: "1M",
        good_name: orderName,
        goods_name: orderName,
        service_period: "구매일로부터 1개월",
        period: "구매일로부터 1개월"
      },
      kcp: {
        good_expr: "1M",
        good_name: orderName,
        goods_name: orderName,
        service_period: "구매일로부터 1개월",
        period: "구매일로부터 1개월"
      },
      kpn: {
        good_expr: "1M",
        good_name: orderName,
        goods_name: orderName,
        service_period: "구매일로부터 1개월",
        period: "구매일로부터 1개월"
      }
    },
    customData: {
      source: "membership_checkout",
      membershipTier,
      productKind,
      billingCycle: cycle,
      amountKrw,
      withDccAddon: includesDcc,
      isOfficialOrg: productKind === "official_org",
      period: "구매일로부터 1개월",
      service_period: "구매일로부터 1개월",
      goods_name: orderName,
      expiryNotice: "이용 기간 만료 시 잔여 혜택은 자동 소진됩니다"
    }
  });

  if (!result.redirected) {
    applyMembershipPaid(pending);
  }
  return result;
}

export function applyMembershipPaid({
  tier,
  billingCycle = "monthly",
  referralCode = null,
  withDccAddon = false,
  kind = null
}) {
  const cycle = "monthly";
  void billingCycle;
  const membershipTier = tier === "b2b" ? "b2b" : "paid";
  const productKind = String(kind || "").toLowerCase();
  try {
    const paidAt = new Date();
    localStorage.setItem("vlue_subscription_paid", "1");
    localStorage.setItem("membershipTier", membershipTier);
    localStorage.setItem("vlue_membership_tier", membershipTier);
    localStorage.setItem("vlue_membership_kind", membershipTier);
    if (withDccAddon || productKind.includes("dcc") || productKind === "official_org") {
      localStorage.setItem("vlue_dcc_addon", "1");
    }
    if (productKind === "official_org" || membershipTier === "b2b") {
      localStorage.setItem("vlue_official_org", "1");
    }
    if (referralCode) localStorage.setItem("vlue_used_referral_code", referralCode);
    const validity = resolveAuthValidityPeriod({ billingCycle: cycle, paidAt });
    writeMembershipBillingMeta({ billingCycle: cycle, paidAt, cycleEndAt: validity?.validUntil || null });
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
  clearPendingPayment();
  try {
    window.dispatchEvent(
      new CustomEvent("vlue-membership-changed", {
        detail: { membershipTier, tier: membershipTier, withDccAddon: Boolean(withDccAddon) }
      })
    );
  } catch {
    /* ignore */
  }
}

export function applyPendingMembershipPayment() {
  let pending = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
  } catch {
    pending = null;
  }
  if (!pending?.tier && !pending?.kind) return null;
  applyMembershipPaid(pending);
  return pending;
}

export function clearPendingMembershipPayment() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}
