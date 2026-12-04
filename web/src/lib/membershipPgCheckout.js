/**
 * 멤버십 구독 결제 — 포트원 V2(KPN/KCP) 결제창.
 * 정식 출시: 월간만. 금액 — 2,200 / 5,600 / 700×N / 합산 / 14,100 / 28,300.
 */
import { defaultPortoneV2RedirectUrl, requestPortoneV2Payment } from "./portoneV2Payment.js";
import { getPortoneV2ChannelKey, getPortoneV2StoreId } from "./portoneV2Env.js";
import { resolveAuthValidityPeriod, writeMembershipBillingMeta } from "./authValidityPeriod.js";
import { clearPendingPayment } from "./postSignupPayment.js";
import {
  MAX_FAMILY_MEMBERS,
  PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW,
  PRICE_OFFICIAL_ORG_MONTHLY_KRW,
  PRICE_PERSONAL_BASIC_MONTHLY_KRW,
  PRICE_PERSONAL_DCC_MONTHLY_KRW,
  PRICE_SPACE_WORLD_MONTHLY_KRW,
  quoteFamilyAddonKrw,
  quotePersonalPlanWithFamilyKrw
} from "./membershipBm.js";

const PENDING_KEY = "vlue_v2_pay_membership";

function buildAllowedMembershipAmounts() {
  const amounts = new Set([
    0,
    PRICE_PERSONAL_BASIC_MONTHLY_KRW,
    PRICE_PERSONAL_DCC_MONTHLY_KRW,
    PRICE_OFFICIAL_ORG_MONTHLY_KRW,
    PRICE_SPACE_WORLD_MONTHLY_KRW
  ]);
  for (let n = 1; n <= MAX_FAMILY_MEMBERS; n += 1) {
    amounts.add(quoteFamilyAddonKrw(n));
    amounts.add(quotePersonalPlanWithFamilyKrw(PRICE_PERSONAL_BASIC_MONTHLY_KRW, n));
    amounts.add(quotePersonalPlanWithFamilyKrw(PRICE_PERSONAL_DCC_MONTHLY_KRW, n));
  }
  return amounts;
}

function inferProductKindFromAmount(amountKrw, fallbackKind) {
  if (amountKrw === PRICE_SPACE_WORLD_MONTHLY_KRW) return "space_world";
  if (amountKrw === PRICE_OFFICIAL_ORG_MONTHLY_KRW) return "official_org";
  if (amountKrw === PRICE_PERSONAL_BASIC_MONTHLY_KRW) return "personal_basic";
  if (amountKrw === PRICE_PERSONAL_DCC_MONTHLY_KRW) return "personal_dcc";
  if (
    amountKrw > 0 &&
    amountKrw % PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW === 0 &&
    amountKrw <= quoteFamilyAddonKrw(MAX_FAMILY_MEMBERS)
  ) {
    return "family_addon";
  }
  if (
    amountKrw > PRICE_PERSONAL_BASIC_MONTHLY_KRW &&
    (amountKrw - PRICE_PERSONAL_BASIC_MONTHLY_KRW) % PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW === 0 &&
    amountKrw <= quotePersonalPlanWithFamilyKrw(PRICE_PERSONAL_BASIC_MONTHLY_KRW, MAX_FAMILY_MEMBERS)
  ) {
    return "personal_basic_with_family";
  }
  if (
    amountKrw > PRICE_PERSONAL_DCC_MONTHLY_KRW &&
    (amountKrw - PRICE_PERSONAL_DCC_MONTHLY_KRW) % PRICE_FAMILY_ADDON_PER_MEMBER_MONTHLY_KRW === 0 &&
    amountKrw <= quotePersonalPlanWithFamilyKrw(PRICE_PERSONAL_DCC_MONTHLY_KRW, MAX_FAMILY_MEMBERS)
  ) {
    return "personal_dcc_with_family";
  }
  return String(fallbackKind || "personal_dcc").toLowerCase();
}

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
    case "personal_basic":
    case "personal_basic_with_family":
      return `VLUE 기본 (${cycleLabel})`;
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
  const allowed = buildAllowedMembershipAmounts();
  if (!allowed.has(amountKrw)) {
    throw new Error(`허용되지 않은 결제 금액입니다: ${amountKrw.toLocaleString("ko-KR")}원`);
  }
  if (amountKrw === 0) {
    throw new Error("결제 금액이 0원입니다. 무상 지원 계정은 별도 결제가 필요 없습니다.");
  }

  const requestedKind = String(kind || tier || "").toLowerCase();
  const explicitKinds = new Set([
    "personal_basic",
    "personal_basic_with_family",
    "personal_dcc",
    "personal_dcc_with_family",
    "family_addon",
    "official_org",
    "space_world",
    "b2b",
    "b2b_admin"
  ]);
  let productKind = explicitKinds.has(requestedKind)
    ? requestedKind === "b2b" || requestedKind === "b2b_admin"
      ? "official_org"
      : requestedKind
    : inferProductKindFromAmount(amountKrw, "personal_dcc");
  productKind = inferProductKindFromAmount(amountKrw, productKind);

  const includesDcc =
    Boolean(withDccAddon) ||
    productKind === "dcc_addon" ||
    productKind === "personal_dcc" ||
    productKind === "personal_dcc_with_family" ||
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
