import { apiUrl } from "./apiBase.js";
import { vlueAuthFetch, vlueAuthHeaders } from "./vlueAuthHeaders.js";

async function parseJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchOfficialAccountPolicy() {
  const res = await fetch(apiUrl("/api/official-accounts/policy"));
  return parseJson(res);
}

export async function fetchMyOfficialAccounts() {
  const res = await vlueAuthFetch(apiUrl("/api/official-accounts/mine"), {
    headers: vlueAuthHeaders()
  });
  return parseJson(res);
}

export async function startOfficialAccountSignup(body) {
  const res = await vlueAuthFetch(apiUrl("/api/official-accounts/signup"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
    body: JSON.stringify(body)
  });
  return parseJson(res);
}

export async function fetchOfficialAccount(id, surface) {
  const qs = surface ? `?surface=${encodeURIComponent(surface)}` : "";
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}${qs}`),
    { headers: vlueAuthHeaders() }
  );
  return parseJson(res);
}

export async function completeOfficialBizVerify(id, body) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/biz-verify`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify(body)
    }
  );
  return parseJson(res);
}

export async function completeOfficialRepPhoneAuth(id) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/rep-phone-auth`),
    {
      method: "POST",
      headers: vlueAuthHeaders()
    }
  );
  return parseJson(res);
}

export async function submitOfficialApplicationForReview(id, body = {}) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/submit-review`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify(body)
    }
  );
  return parseJson(res);
}

export async function saveOfficialDccFields(id, rows) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/dcc-fields`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({ rows })
    }
  );
  return parseJson(res);
}

export async function saveOfficialPublicDirectory(id, entries) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/public-directory`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({ entries })
    }
  );
  return parseJson(res);
}

export async function saveOfficialShowcase(id, showcaseStyleJson) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/showcase`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({ showcaseStyleJson })
    }
  );
  return parseJson(res);
}

export async function saveOfficialStripBanner(id, { stripBannerJson, logoUrl }) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/strip-banner`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({ stripBannerJson, logoUrl })
    }
  );
  return parseJson(res);
}

export async function addOfficialNumber(id, body) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/numbers`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify(body)
    }
  );
  return parseJson(res);
}

export async function removeOfficialNumber(id, numberId) {
  const res = await vlueAuthFetch(
    apiUrl(
      `/api/official-accounts/${encodeURIComponent(id)}/numbers/${encodeURIComponent(numberId)}`
    ),
    { method: "DELETE", headers: vlueAuthHeaders() }
  );
  return parseJson(res);
}

export async function addOfficialStaff(id, body) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/staff`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify(body)
    }
  );
  return parseJson(res);
}

export async function leaveOfficialStaff(id, memberUserId) {
  const res = await vlueAuthFetch(
    apiUrl(
      `/api/official-accounts/${encodeURIComponent(id)}/staff/${encodeURIComponent(memberUserId)}/leave`
    ),
    { method: "POST", headers: vlueAuthHeaders() }
  );
  return parseJson(res);
}

export async function sendOfficialNotification(id, body) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/notifications`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify(body)
    }
  );
  return parseJson(res);
}

export async function listOfficialNotifications(id, limit = 50) {
  const qs = new URLSearchParams({ limit: String(limit) });
  const res = await vlueAuthFetch(
    apiUrl(`/api/official-accounts/${encodeURIComponent(id)}/notifications?${qs}`),
    { headers: vlueAuthHeaders() }
  );
  return parseJson(res);
}

/** 앱/웹 공통 — 공식계정 전용 콘솔 URL (일반 www 홈과 분리) */
export function resolveOfficialAdminPortalUrl(surface) {
  // lazy import-free: keep in sync with officialConsoleRoute.js
  const isMobile = surface === "mobile_web";
  try {
    const host =
      typeof window !== "undefined" ? String(window.location.hostname || "").toLowerCase() : "";
    const path =
      typeof window !== "undefined"
        ? String(window.location.pathname || "").replace(/\/+$/, "") || "/"
        : "/";
    const inAppShell =
      path === "/app" ||
      path.startsWith("/app/") ||
      (typeof navigator !== "undefined" &&
        /VLUE-(Android|iOS|PC)-App/i.test(String(navigator.userAgent || "")));
    const useProdMarketing =
      inAppShell ||
      (!host.includes("localhost") &&
        host !== "127.0.0.1" &&
        host !== "www.vlue.kr" &&
        host !== "m.vlue.kr" &&
        host !== "vlue.kr");

    if (useProdMarketing) {
      return isMobile
        ? "https://m.vlue.kr/m/official-console"
        : "https://www.vlue.kr/official-console";
    }

    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.vlue.kr";
    if (isMobile) return `${origin}/m/official-console`;
    return `${origin}/official-console`;
  } catch {
    return isMobile
      ? "https://m.vlue.kr/m/official-console"
      : "https://www.vlue.kr/official-console";
  }
}

export function detectOfficialAdminSurface() {
  if (typeof window === "undefined") return "pc_web";
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path.startsWith("/m/") || path === "/m") return "mobile_web";
  if (window.matchMedia && window.matchMedia("(max-width: 768px)").matches) return "mobile_web";
  return "pc_web";
}
