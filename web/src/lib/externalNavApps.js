/**
 * 가족위치 → 외부 내비/지도 5종 딥링크.
 * T-MAP Open API appKey 불필요. 카카오내비는 네이티브 SDK 브릿지 사용.
 */

const STORE = {
  kakaonavi: {
    packageName: "com.locnall.KimGiSa",
    market: "market://details?id=com.locnall.KimGiSa",
    web: "https://play.google.com/store/apps/details?id=com.locnall.KimGiSa"
  },
  kakaomap: {
    packageName: "net.daum.android.map",
    market: "market://details?id=net.daum.android.map",
    web: (lat, lng, name) =>
      `https://map.kakao.com/link/to/${encodeURIComponent(name || "목적지")},${lat},${lng}`
  },
  googlenav: {
    packageName: "com.google.android.apps.maps",
    market: "market://details?id=com.google.android.apps.maps",
    web: (lat, lng) =>
      `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`
  },
  tmap: {
    packageName: "com.skt.tmap.ku",
    market: "market://details?id=com.skt.tmap.ku",
    web: "https://play.google.com/store/apps/details?id=com.skt.tmap.ku"
  },
  navermap: {
    packageName: "com.nhn.android.nmap",
    market: "market://details?id=com.nhn.android.nmap",
    web: (lat, lng, name) =>
      `https://map.naver.com/v5/directions/-/-/-/car?c=${lng},${lat},15,0,0,0,dh&destination=${encodeURIComponent(
        `${name || "목적지"},${lat},${lng}`
      )}`
  }
};

export const EXTERNAL_NAV_APPS = [
  { id: "kakaonavi", label: "카카오내비" },
  { id: "kakaomap", label: "카카오지도" },
  { id: "googlenav", label: "구글내비" },
  { id: "tmap", label: "T-MAP" },
  { id: "navermap", label: "네이버지도" }
];

function bridge() {
  if (typeof window === "undefined") return null;
  return window.Android || window.VlueLettering || null;
}

export function resolveNavAppPackageId() {
  const b = bridge();
  try {
    const id = b?.getApplicationId?.();
    if (id) return String(id);
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== "undefined" && window.__VLUE_KIDS_APP__) return "com.vlue.kids";
  } catch {
    /* ignore */
  }
  return "kr.vlue.app";
}

function isIos() {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

function encodeName(name) {
  return encodeURIComponent(String(name || "목적지").trim() || "목적지");
}

/**
 * @param {{ id: string, lat: number, lng: number, name?: string, address?: string }} opts
 */
export function buildExternalNavLaunch(opts) {
  const lat = Number(opts.lat);
  const lng = Number(opts.lng);
  const name = String(opts.name || opts.address || "목적지").trim() || "목적지";
  const id = opts.id;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: "좌표가 없습니다." };
  }

  const store = STORE[id];
  if (!store) return { ok: false, error: "지원하지 않는 앱입니다." };

  if (id === "kakaonavi") {
    return {
      ok: true,
      id,
      useKakaoNaviBridge: true,
      name,
      lat,
      lng,
      packageName: store.packageName,
      fallbackUrl: store.market,
      fallbackWeb: store.web
    };
  }

  let url = "";
  let fallbackUrl = "";

  if (id === "kakaomap") {
    url = `kakaomap://route?ep=${lat},${lng}&by=car`;
    fallbackUrl = typeof store.web === "function" ? store.web(lat, lng, name) : store.web;
  } else if (id === "googlenav") {
    url = `google.navigation:q=${lat},${lng}`;
    fallbackUrl = typeof store.web === "function" ? store.web(lat, lng, name) : store.web;
  } else if (id === "tmap") {
    if (isIos()) {
      url = `tmap://route?rGoName=${encodeName(name)}&rGoX=${lng}&rGoY=${lat}`;
    } else {
      url = `tmap://route?referrer=com.skt.Tmap&goalx=${lng}&goaly=${lat}&goalname=${encodeName(name)}`;
    }
    fallbackUrl = store.market;
  } else if (id === "navermap") {
    const appname = encodeURIComponent(resolveNavAppPackageId());
    url = `nmap://navigation?dlat=${lat}&dlng=${lng}&dname=${encodeName(name)}&appname=${appname}`;
    fallbackUrl = typeof store.web === "function" ? store.web(lat, lng, name) : store.web;
  }

  return {
    ok: true,
    id,
    url,
    packageName: store.packageName,
    fallbackUrl: fallbackUrl || store.market,
    fallbackWeb: typeof store.web === "function" ? store.web(lat, lng, name) : store.web
  };
}

function openUrl(url) {
  const b = bridge();
  if (b?.openExternalUrl) {
    b.openExternalUrl(String(url));
    return true;
  }
  if (typeof window !== "undefined") {
    window.location.href = url;
    return true;
  }
  return false;
}

/**
 * @param {{ id: string, lat: number, lng: number, name?: string, address?: string }} opts
 */
export function launchExternalNavApp(opts) {
  const built = buildExternalNavLaunch(opts);
  if (!built.ok) return built;

  const b = bridge();

  if (built.useKakaoNaviBridge) {
    try {
      if (typeof b?.openKakaoNavi === "function") {
        b.openKakaoNavi(String(built.name), String(built.lng), String(built.lat));
        return { ok: true, id: built.id, channel: "openKakaoNavi" };
      }
    } catch {
      /* fallback below */
    }
    openUrl(built.fallbackUrl || STORE.kakaonavi.market);
    return { ok: true, id: built.id, channel: "store_fallback" };
  }

  try {
    if (typeof b?.openExternalNav === "function") {
      b.openExternalNav(
        String(built.id),
        String(built.url || ""),
        String(built.fallbackUrl || ""),
        String(built.packageName || "")
      );
      return { ok: true, id: built.id, channel: "openExternalNav" };
    }
  } catch {
    /* continue */
  }

  try {
    openUrl(built.url);
    return { ok: true, id: built.id, channel: "openExternalUrl" };
  } catch {
    if (built.fallbackUrl) openUrl(built.fallbackUrl);
    return { ok: true, id: built.id, channel: "fallback" };
  }
}
