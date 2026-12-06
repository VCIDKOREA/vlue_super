import { apiUrl } from "./apiBase.js";
import { vlueAuthFetch, vlueAuthHeaders } from "./vlueAuthHeaders.js";

async function parseJson(res) {
  return res.json().catch(() => null);
}

export async function fetchSpaceWorldBootstrap() {
  const res = await vlueAuthFetch(apiUrl("/api/space-world/bootstrap"), {
    headers: vlueAuthHeaders()
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function putSpaceWorldRegion(regionCode) {
  const res = await vlueAuthFetch(apiUrl("/api/space-world/region"), {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
    body: JSON.stringify({ regionCode })
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function putSpaceWorldCharacter(character) {
  const res = await vlueAuthFetch(apiUrl("/api/space-world/character"), {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
    body: JSON.stringify(character)
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function postEnsureDefaultHome() {
  const res = await vlueAuthFetch(apiUrl("/api/space-world/homes/ensure-default"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() }
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function fetchSpaceHome(homeId) {
  const res = await vlueAuthFetch(apiUrl(`/api/space-world/homes/${encodeURIComponent(homeId)}`), {
    headers: vlueAuthHeaders()
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function joinSpaceHomeVisit(homeId, clientSurface = "web") {
  const res = await vlueAuthFetch(apiUrl(`/api/space-world/homes/${encodeURIComponent(homeId)}/visits`), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
    body: JSON.stringify({ clientSurface })
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function heartbeatSpaceHomeVisit(homeId, visitId) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/space-world/homes/${encodeURIComponent(homeId)}/visits/heartbeat`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
      body: JSON.stringify({ visitId })
    }
  );
  const data = await parseJson(res);
  return { res, data };
}

export async function leaveSpaceHomeVisit(homeId, visitId) {
  const res = await vlueAuthFetch(apiUrl(`/api/space-world/homes/${encodeURIComponent(homeId)}/visits`), {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...vlueAuthHeaders() },
    body: JSON.stringify({ visitId })
  });
  const data = await parseJson(res);
  return { res, data };
}

export async function fetchSpaceHomeVisitors(homeId) {
  const res = await vlueAuthFetch(
    apiUrl(`/api/space-world/homes/${encodeURIComponent(homeId)}/visitors`),
    { headers: vlueAuthHeaders() }
  );
  const data = await parseJson(res);
  return { res, data };
}

export const GENDER_LABELS = { m: "남성", f: "여성", n: "선택 안 함" };
export const HAIR_LABELS = {
  hair_basic_short: "숏",
  hair_basic_medium: "미디엄",
  hair_basic_long: "롱"
};
export const OUTFIT_LABELS = {
  outfit_basic_casual: "캐주얼",
  outfit_basic_smart: "스마트",
  outfit_basic_sport: "스포츠"
};

export function regionLabel(regions, code) {
  const hit = (regions || []).find((r) => r.code === code);
  return hit?.labelKo || code || "—";
}
