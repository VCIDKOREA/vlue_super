/**
 * 플로팅/상태알림바 「DCC공유」— 마이페이지 「카카오톡으로 보내기」와 동일 경로.
 * prepare 를 미리 워밍하고, 이벤트 시 동기 open 을 우선한다.
 */
import { buildUserLetteringCard } from "./letteringBizcardProfile.js";
import { isPaidLetteringTier } from "./letteringMembership.js";
import { readMembershipTier } from "./bizcardAccountSync.js";
import {
  prepareKakaoBizcardShare,
  openPreparedKakaoBizcardShare
} from "./kakaoBizcardFeedShare.js";
import { LETTERING_BIZCARD_CHANGED_EVENT } from "./letteringBizcardStorage.js";
import {
  SHOWCASE_STYLE_CHANGED_EVENT,
  SHOWCASE_LIVE_STYLE_CHANGED_EVENT
} from "./showcase/showcaseStyleStorage.js";

export const VLUE_OPEN_DCC_KAKAO_SHARE_EVENT = "vlue-open-dcc-kakao-share";

let prepared = null;
let preparing = null;
let warmGen = 0;

function readTier() {
  try {
    return readMembershipTier() || "free";
  } catch {
    return "free";
  }
}

function toast(msg) {
  const text = String(msg || "").trim();
  if (!text) return;
  try {
    window.dispatchEvent(new CustomEvent("vlue-toast", { detail: { message: text } }));
  } catch {
    /* ignore */
  }
  try {
    window.alert?.(text);
  } catch {
    /* ignore */
  }
}

/** 네이티브 플로팅이 앱 UI 없이 카톡을 직행할 수 있게 페이로드 캐시 */
function cachePayloadToNative(prepared) {
  try {
    if (!prepared?.ok || !prepared?.payload) return;
    const raw = JSON.stringify(prepared);
    window.Android?.cacheDccKakaoSharePayload?.(raw);
    window.VlueLettering?.cacheDccKakaoSharePayload?.(raw);
  } catch {
    /* ignore */
  }
}

export async function warmDccKakaoSharePrepare() {
  const tier = readTier();
  if (!isPaidLetteringTier(tier)) {
    prepared = null;
    return null;
  }
  const gen = ++warmGen;
  const card = buildUserLetteringCard({ membershipTier: tier });
  if (!card?.phone) {
    prepared = { ok: false, error: "명함 전화번호가 없습니다. 명함을 저장한 뒤 다시 시도해 주세요." };
    return prepared;
  }
  preparing = prepareKakaoBizcardShare(card)
    .then((r) => {
      if (gen === warmGen) prepared = r;
      cachePayloadToNative(r);
      return r;
    })
    .catch((e) => {
      const fail = {
        ok: false,
        error: e instanceof Error ? e.message : "카카오 공유 준비에 실패했습니다."
      };
      if (gen === warmGen) prepared = fail;
      return fail;
    })
    .finally(() => {
      if (gen === warmGen) preparing = null;
    });
  return preparing;
}

/**
 * 플로팅 탭 → 카톡 공유 창.
 * 준비된 페이로드가 있으면 즉시 sendDefault, 없으면 준비 후 재시도.
 */
export async function openDccKakaoShareQuick() {
  const tier = readTier();
  if (!isPaidLetteringTier(tier)) {
    toast("DCC 카톡 공유는 유료(인증명함) 회원만 사용할 수 있습니다.");
    return { ok: false, error: "paid_only" };
  }

  if (prepared?.ok) {
    cachePayloadToNative(prepared);
    const r = openPreparedKakaoBizcardShare(prepared);
    if (!r.ok && r.error) toast(r.error);
    // Refresh payload in background for next tap
    void warmDccKakaoSharePrepare();
    return r;
  }

  toast("카카오 공유를 준비 중입니다…");
  const next = preparing ? await preparing : await warmDccKakaoSharePrepare();
  if (!next?.ok) {
    toast(next?.error || "카카오 공유를 준비하지 못했습니다.");
    return next || { ok: false };
  }
  const r = openPreparedKakaoBizcardShare(next);
  if (!r.ok && r.error) toast(r.error);
  void warmDccKakaoSharePrepare();
  return r;
}

/** App 부트 시 1회 — 이벤트 리스너 + 워밍 */
export function installDccKakaoShareQuickListeners() {
  const onOpen = () => {
    void openDccKakaoShareQuick();
  };
  const onInvalidate = () => {
    prepared = null;
    void warmDccKakaoSharePrepare();
  };
  window.addEventListener(VLUE_OPEN_DCC_KAKAO_SHARE_EVENT, onOpen);
  window.addEventListener(LETTERING_BIZCARD_CHANGED_EVENT, onInvalidate);
  window.addEventListener(SHOWCASE_STYLE_CHANGED_EVENT, onInvalidate);
  window.addEventListener(SHOWCASE_LIVE_STYLE_CHANGED_EVENT, onInvalidate);
  void warmDccKakaoSharePrepare();
  return () => {
    window.removeEventListener(VLUE_OPEN_DCC_KAKAO_SHARE_EVENT, onOpen);
    window.removeEventListener(LETTERING_BIZCARD_CHANGED_EVENT, onInvalidate);
    window.removeEventListener(SHOWCASE_STYLE_CHANGED_EVENT, onInvalidate);
    window.removeEventListener(SHOWCASE_LIVE_STYLE_CHANGED_EVENT, onInvalidate);
  };
}
