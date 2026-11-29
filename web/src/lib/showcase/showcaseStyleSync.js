import { fetchShowcaseStyleBundle, putShowcaseStyleBundle } from "./showcaseStyleApi.js";
import { slimShowcaseStyleForPersistWithVersion as slimShowcaseStyleForPersist } from "./slimShowcaseStyleForPersist.js";
import { hasShowcaseBgmConfigured, hasPlayableShowcaseBgm } from "./showcaseBgmPresets.js";
import {
  readLiveShowcaseSource,
  readLiveShowcaseStyle,
  readShowcaseStyle,
  writeLiveShowcaseStyle,
  writeShowcaseStyle,
  createDefaultShowcaseStyle,
  SHOWCASE_LIVE_STYLE_STORAGE_KEY,
  SHOWCASE_LIVE_SOURCE_STORAGE_KEY
} from "./showcaseStyleStorage.js";
import { readDccLinePreview, readSelectedDccLineId } from "../dccLineState.js";

export const SHOWCASE_STYLE_META_KEY = "vlue_showcase_style_meta_v1";
const SHOWCASE_SERVER_REVISION_KEY = "vlue_showcase_server_revision_v1";

let pushTimer = null;
let hydrateInFlight = null;
/** 이번 실행에서 서버 쇼케이스를 한 번 받은 뒤에만 로컬 푸시를 연다. */
let serverHydrated = false;
let pendingPushAfterHydrate = false;
/** 앱 로그인 hydrate 직후 설정 시트가 재요청하지 않도록 */
let lastHydrateOkAt = 0;
let poolerCallCount = 0;

const isDev =
  typeof import.meta !== "undefined" &&
  Boolean(import.meta.env?.DEV || import.meta.env?.MODE === "development");

/** 개발: 5분 / 운영: 60초 — 원격 Pooler 낭비 방지 */
const HYDRATE_COOLDOWN_MS = isDev ? 300_000 : 60_000;

function readShowcaseServerRevision() {
  try {
    return String(localStorage.getItem(SHOWCASE_SERVER_REVISION_KEY) || "").trim();
  } catch {
    return "";
  }
}

function writeShowcaseServerRevision(at) {
  const value = String(at || "").trim();
  if (!value) return;
  try {
    localStorage.setItem(SHOWCASE_SERVER_REVISION_KEY, value);
  } catch {
    /* ignore */
  }
}

function noteShowcaseServerReady(ok) {
  if (
    ok ||
    showcaseStyleHasContent(readShowcaseStyle()) ||
    showcaseStyleHasContent(readLiveShowcaseStyle())
  ) {
    serverHydrated = true;
  }
  if (serverHydrated && pendingPushAfterHydrate) {
    pendingPushAfterHydrate = false;
    scheduleShowcaseStylePush(400);
  }
}

function markShowcaseHydrateOk() {
  lastHydrateOkAt = Date.now();
  noteShowcaseServerReady(true);
}

export function readLocalShowcaseStyleUpdatedAt() {
  try {
    const raw = localStorage.getItem(SHOWCASE_STYLE_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const at = String(parsed?.updatedAt || "").trim();
    return at || null;
  } catch {
    return null;
  }
}

export function writeLocalShowcaseStyleUpdatedAt(iso) {
  const updatedAt = String(iso || new Date().toISOString());
  try {
    localStorage.setItem(SHOWCASE_STYLE_META_KEY, JSON.stringify({ updatedAt }));
  } catch {
    /* ignore */
  }
  return updatedAt;
}

export function bumpLocalShowcaseStyleUpdatedAt() {
  return writeLocalShowcaseStyleUpdatedAt(new Date().toISOString());
}

function notePoolerCall(kind) {
  poolerCallCount += 1;
  if (isDev && typeof console !== "undefined") {
    console.info(`[egress] showcase-style ${kind} (#${poolerCallCount})`);
  }
}

function isIndependentDccLine() {
  const id = readSelectedDccLineId();
  if (!id) return false;
  return !readDccLinePreview()?.isCertified;
}

function pageHasPhotos(page) {
  if (!page || typeof page !== "object") return false;
  const photos = page?.gallery?.photos || page?.photos || [];
  return Array.isArray(photos) && photos.some((ph) => String(ph?.url || ph || "").trim());
}

function pageHasSubstance(page) {
  if (pageHasPhotos(page)) return true;
  const text = String(page?.richCustom?.bodyText || page?.caption || page?.title || "").trim();
  if (text) return true;
  const link = page?.businessLink;
  return Boolean(link && typeof link === "object" && String(link.url || link.href || "").trim());
}

/** 사진·쇼셜링크·본문·BGM·페이지 등 실질 편집 여부 */
export function showcaseStyleHasContent(style) {
  if (!style || typeof style !== "object") return false;
  const photos = Array.isArray(style.gallery?.photos)
    ? style.gallery.photos.filter((ph) => String(ph?.url || ph || "").trim()).length
    : 0;
  const hasShortVideo = Boolean(
    style.gallery &&
      typeof style.gallery === "object" &&
      style.gallery.shortVideo &&
      typeof style.gallery.shortVideo === "object" &&
      !Array.isArray(style.gallery.shortVideo) &&
      String(style.gallery.shortVideo.videoUrl || "").trim()
  );
  const pagePhotos = Array.isArray(style.pages) ? style.pages.some(pageHasSubstance) : false;
  const outlinks = style.commercial?.outlinks || {};
  const hasOutlink = Object.values(outlinks).some((v) => String(v || "").trim());
  const links = Array.isArray(style.commercial?.links) ? style.commercial.links.length : 0;
  const body = String(style.richCustom?.bodyText || "").trim();
  const tags = Array.isArray(style.tags) ? style.tags.length : 0;
  const bgmOn =
    hasShowcaseBgmConfigured(style) ||
    hasPlayableShowcaseBgm(style) ||
    (style.bgm?.mode && style.bgm.mode !== "none");
  return (
    photos > 0 ||
    hasShortVideo ||
    pagePhotos ||
    hasOutlink ||
    links > 0 ||
    Boolean(body) ||
    tags > 0 ||
    Boolean(bgmOn)
  );
}

/** 재설치 등으로 로컬 쇼케이스가 비었는지 */
export function needsShowcaseStyleLocalRestore() {
  return (
    !showcaseStyleHasContent(readShowcaseStyle()) &&
    !showcaseStyleHasContent(readLiveShowcaseStyle())
  );
}

export function applyServerBundle(bundle, { reason = "hydrate", clearMissing = false } = {}) {
  const editor =
    bundle.editor && typeof bundle.editor === "object" ? bundle.editor : null;
  const live = bundle.live && typeof bundle.live === "object" ? bundle.live : null;
  const liveSource = bundle.liveSource?.source === "mycase" ? "mycase" : "editor";
  const editorHas = showcaseStyleHasContent(editor);
  const liveHas = showcaseStyleHasContent(live);

  /*
   * 재설치 복원: 서버 editor 가 빈 객체(또는 null)이고 live 만 채워져 있으면
   * 예전 코드가 빈 editor 를 그대로 써서 설정 화면이 텅 비어 보였다.
   * 내용 있는 쪽을 우선해 설정·송출 둘 다 채운다.
   */
  if (editorHas) {
    writeShowcaseStyle(editor, { replace: true, skipSync: true });
  } else if (liveHas) {
    writeShowcaseStyle(live, { replace: true, skipSync: true });
  } else if (clearMissing) {
    writeShowcaseStyle(createDefaultShowcaseStyle(), { replace: true, skipSync: true });
  }

  if (liveHas) {
    writeLiveShowcaseStyle(live, { source: liveSource, skipSync: true });
  } else if (editorHas) {
    writeLiveShowcaseStyle(editor, { source: "editor", skipSync: true });
  } else if (clearMissing) {
    try {
      localStorage.removeItem(SHOWCASE_LIVE_STYLE_STORAGE_KEY);
      localStorage.removeItem(SHOWCASE_LIVE_SOURCE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  if (bundle.updatedAt) {
    writeLocalShowcaseStyleUpdatedAt(bundle.updatedAt);
    writeShowcaseServerRevision(bundle.updatedAt);
  }
  else if (clearMissing) writeLocalShowcaseStyleUpdatedAt(new Date(0).toISOString());
  if (bundle.badge && typeof bundle.badge === "object") {
    import("../vlueVerifiedBadgeApi.js")
      .then((m) =>
        m.writeVlueBadgeLocal?.({
          vlueVerifiedBadge: Boolean(bundle.badge.vlueVerifiedBadge),
          showcaseShareCount: Number(bundle.badge.showcaseShareCount) || 0
        })
      )
      .catch(() => {});
  }
  try {
    const prefer = liveHas ? live : editorHas ? editor : null;
    if (prefer) {
      import("../bizcardAccountSync.js")
        .then((m) => {
          m.syncDccBroadcastKeyFromStyle?.(prefer);
          m.syncVcidBroadcastKeyFromStyle?.(prefer);
        })
        .catch(() => {});
    }
  } catch {
    /* ignore */
  }
  void reason;
  return { editorHas, liveHas, seededEditorFromLive: !editorHas && liveHas };
}

export async function pushShowcaseStyleBundle(opts = {}) {
  const force = Boolean(opts.force);
  const editorRaw = readShowcaseStyle();
  const liveRaw = readLiveShowcaseStyle();
  const editorHas = showcaseStyleHasContent(editorRaw);
  const liveHas = showcaseStyleHasContent(liveRaw);

  /* 재설치·송출 토글의 force 도 빈 로컬을 서버에 올리지 않는다. */
  if (!editorHas && !liveHas) {
    return { ok: true, skipped: true, reason: "empty_local" };
  }

  const editor = slimShowcaseStyleForPersist(editorRaw);
  const liveSlim = liveRaw ? slimShowcaseStyleForPersist(liveRaw) : null;
  const liveSource = readLiveShowcaseSource() || { source: "editor", at: Date.now() };
  const clientUpdatedAt = readLocalShowcaseStyleUpdatedAt() || bumpLocalShowcaseStyleUpdatedAt();

  notePoolerCall("PUT");
  const payload = {
    editor: editorHas ? editor : liveSlim,
    liveSource,
    clientUpdatedAt,
    baseUpdatedAt: readShowcaseServerRevision() || undefined
  };
  if (opts.rewardedGrantId) payload.rewardedGrantId = String(opts.rewardedGrantId);
  /* live 키 없음 = 서버 송출본 유지. null 은 보내지 않음 */
  if (liveHas && liveSlim) {
    payload.live = liveSlim;
  } else if (force && editorHas && payload.editor) {
    payload.live = payload.editor;
  }
  const result = await putShowcaseStyleBundle(payload);

  if (result.conflict || result.preserved) {
    applyServerBundle(result, { reason: result.preserved ? "preserved" : "conflict" });
    return {
      ok: !result.conflict,
      conflict: Boolean(result.conflict),
      preserved: Boolean(result.preserved),
      appliedServer: true
    };
  }
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  if (result.updatedAt) {
    writeLocalShowcaseStyleUpdatedAt(result.updatedAt);
    writeShowcaseServerRevision(result.updatedAt);
  }
  return { ok: true };
}

export function scheduleShowcaseStylePush(delayMs = 900) {
  if (typeof window === "undefined") return;
  if (!serverHydrated) {
    pendingPushAfterHydrate = true;
    return;
  }
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushShowcaseStyleBundle();
  }, delayMs);
}

/**
 * 로그인·앱 기동 시 — 서버 ↔ 로컬 동기화 (조건부 GET + 로컬 우선)
 * @param {{ forceServer?: boolean }} [opts]
 */
export async function hydrateShowcaseStyleFromServer(opts = {}) {
  const forceServer = Boolean(opts.forceServer);
  if (hydrateInFlight && !forceServer) return hydrateInFlight;
  if (!forceServer && lastHydrateOkAt && Date.now() - lastHydrateOkAt < HYDRATE_COOLDOWN_MS) {
    return { ok: true, applied: false, skipped: true, recent: true };
  }
  const run = (async () => {
    notePoolerCall(forceServer ? "GET-force" : "GET");
    const remote = await fetchShowcaseStyleBundle({
      force: forceServer,
      ifNoneMatch: forceServer ? "" : readLocalShowcaseStyleUpdatedAt()
    });
    if (!remote.ok) {
      noteShowcaseServerReady(false);
      return { ok: false, error: remote.error };
    }

    if (remote.unchanged) {
      markShowcaseHydrateOk();
      if (remote.updatedAt) {
        writeLocalShowcaseStyleUpdatedAt(remote.updatedAt);
        writeShowcaseServerRevision(remote.updatedAt);
      }
      return { ok: true, applied: false, unchanged: true, pushed: false };
    }

    if (forceServer) {
      /* clearMissing 금지 — 빈 서버 응답으로 로컬(또는 방금 복원분)을 날리지 않음 */
      const applied = applyServerBundle(remote, { reason: "forceServer", clearMissing: false });
      markShowcaseHydrateOk();
      try {
        window.dispatchEvent(new CustomEvent("vlue-showcase-style-changed"));
        window.dispatchEvent(new CustomEvent("vlue-showcase-live-style-changed"));
      } catch {
        /* ignore */
      }
      /* skipPush: 다른 기기 복원 직후 옛 로컬을 서버에 다시 쓰지 않음 */
      if (
        !opts.skipPush &&
        !isIndependentDccLine() &&
        (applied?.seededEditorFromLive || showcaseStyleHasContent(readShowcaseStyle()))
      ) {
        void pushShowcaseStyleBundle({ force: true });
      }
      return { ok: true, applied: true, pushed: false, forceServer: true };
    }

    const localEditor = readShowcaseStyle();
    const localLive = readLiveShowcaseStyle();
    const localHas =
      showcaseStyleHasContent(localEditor) || showcaseStyleHasContent(localLive);
    const remoteHas =
      showcaseStyleHasContent(remote.editor) || showcaseStyleHasContent(remote.live);
    const localAt = readLocalShowcaseStyleUpdatedAt();
    const serverAt = remote.updatedAt;
    const localMs = localAt ? Date.parse(localAt) : 0;
    const serverMs = serverAt ? Date.parse(serverAt) : 0;

    if (!remoteHas && localHas) {
      if (isIndependentDccLine()) {
        applyServerBundle(remote, { reason: "empty-line", clearMissing: true });
        markShowcaseHydrateOk();
        return { ok: true, applied: true, pushed: false };
      }
      const pushed = await pushShowcaseStyleBundle();
      markShowcaseHydrateOk();
      return { ok: true, applied: false, pushed: Boolean(pushed.ok) };
    }

    if (remoteHas && (!localHas || serverMs > localMs + 500)) {
      applyServerBundle(remote, { reason: "hydrate" });
      markShowcaseHydrateOk();
      try {
        window.dispatchEvent(new CustomEvent("vlue-showcase-style-changed"));
        window.dispatchEvent(new CustomEvent("vlue-showcase-live-style-changed"));
      } catch {
        /* ignore */
      }
      return { ok: true, applied: true, pushed: false };
    }

    if (localHas && localMs > serverMs + 500) {
      if (isIndependentDccLine() && !remoteHas) {
        applyServerBundle(remote, { reason: "empty-line", clearMissing: true });
        markShowcaseHydrateOk();
        return { ok: true, applied: true, pushed: false };
      }
      const pushed = await pushShowcaseStyleBundle();
      markShowcaseHydrateOk();
      return { ok: true, applied: false, pushed: Boolean(pushed.ok) };
    }

    markShowcaseHydrateOk();
    return { ok: true, applied: false, pushed: false, inSync: true };
  })();

  if (!forceServer) {
    hydrateInFlight = run.finally(() => {
      hydrateInFlight = null;
    });
    return hydrateInFlight;
  }
  return run;
}

/** 로컬 편집본이 비었고 라이브만 있으면 설정 화면에 시딩 */
export function seedEditorFromLocalLiveIfEmpty() {
  if (showcaseStyleHasContent(readShowcaseStyle())) return false;
  const live = readLiveShowcaseStyle();
  if (!showcaseStyleHasContent(live)) return false;
  writeShowcaseStyle(live, { replace: true, skipSync: true });
  try {
    window.dispatchEvent(new CustomEvent("vlue-showcase-style-changed"));
  } catch {
    /* ignore */
  }
  return true;
}

/** 재설치·빈 로컬 전용 — 서버본을 강제로 가져와 편집/라이브에 채운다 */
export async function restoreShowcaseStyleFromServer() {
  lastHydrateOkAt = 0;
  return hydrateShowcaseStyleFromServer({ forceServer: true });
}

let deviceSyncInFlight = null;
let lastDeviceSyncAt = 0;
/** 앱 복귀 연타 시 Pooler 중복 방지. 로그인·설정 진입은 bypass */
const DEVICE_SYNC_COOLDOWN_MS = 15_000;

function emitShowcaseStyleApplied() {
  try {
    window.dispatchEvent(new CustomEvent("vlue-showcase-style-changed"));
    window.dispatchEvent(new CustomEvent("vlue-showcase-live-style-changed"));
  } catch {
    /* ignore */
  }
}

/**
 * 웹에서 저장한 쇼케이스를 앱(다른 기기)에 반영.
 * 활성 멀티 프로필 번들이 더 최신이면 그 쇼케이스를, 아니면 계정 마스터 쇼케이스를 쓴다.
 * 기기에 남은 localStorage 가 서버보다 새 것처럼 보여도 여기서는 서버를 덮어쓰지 않는다.
 */
export async function syncShowcaseFromServer(opts = {}) {
  const bypass = Boolean(opts.bypassCooldown);
  if (!bypass && lastDeviceSyncAt && Date.now() - lastDeviceSyncAt < DEVICE_SYNC_COOLDOWN_MS) {
    return { ok: true, applied: false, skipped: true, recent: true };
  }
  if (deviceSyncInFlight) return deviceSyncInFlight;
  const run = (async () => {
    const userBundle = await fetchShowcaseStyleBundle({ force: true, userOnly: true });
    const userHas =
      Boolean(userBundle?.ok) &&
      (showcaseStyleHasContent(userBundle.editor) || showcaseStyleHasContent(userBundle.live));
    const userMs = Date.parse(userBundle?.updatedAt || "") || 0;

    try {
      const { fetchDccAgentProfiles, fetchDccProfileBundle } = await import("../dccAgentProfilesApi.js");
      const { switchToMultiDccProfile } = await import("../multiDccSwitch.js");
      const listed = await fetchDccAgentProfiles();
      const profiles = Array.isArray(listed?.profiles) ? listed.profiles : [];
      const active =
        profiles.find((p) => p?.id && p.id === listed?.activeId) ||
        profiles.find((p) => p?.isActive) ||
        null;
      if (active?.id) {
        const bundle = await fetchDccProfileBundle(active.id);
        const editor = bundle?.showcase?.editor;
        const live = bundle?.showcase?.live;
        const profileHas = showcaseStyleHasContent(editor) || showcaseStyleHasContent(live);
        const stampMs = (style) =>
          Date.parse(style?.savedAt || style?.clientUpdatedAt || "") || 0;
        const profileMs = Math.max(stampMs(editor), stampMs(live));
        /*
         * 계정 저장 직후 프로필 savedAt 을 클라이언트 시계로 다시 찍으면
         * 항상 프로필이 더 최신처럼 보여 앱이 옛 번들로 덮어썼다.
         * 계정 쇼케이스에 내용이 있으면 그 값을 송출 원본으로 쓴다.
         */
        if (!userHas && profileHas && profileMs >= userMs) {
          await switchToMultiDccProfile(active, {
            preferredLineId: active.assignedLineIds?.[0] || ""
          });
          markShowcaseHydrateOk();
          return { ok: true, applied: true, source: "profile", profileId: active.id };
        }
        if (userHas) {
          try {
            const { putDccProfileBundle } = await import("../dccAgentProfilesApi.js");
            await putDccProfileBundle(active.id, {
              showcase: {
                editor: userBundle.editor,
                live: userBundle.live || userBundle.editor
              }
            });
          } catch {
            /* 계정 쇼케이스는 아래에서 적용 */
          }
        }
      }
    } catch {
      /* 프로필 조회 실패 시 계정 쇼케이스로 폴백 */
    }

    if (!userBundle?.ok) {
      noteShowcaseServerReady(false);
      return { ok: false, error: userBundle?.error || "fetch_failed" };
    }
    applyServerBundle(userBundle, { reason: "device-sync", clearMissing: false });
    markShowcaseHydrateOk();
    emitShowcaseStyleApplied();
    return { ok: true, applied: true, source: "user" };
  })();
  deviceSyncInFlight = run.finally(() => {
    deviceSyncInFlight = null;
    lastDeviceSyncAt = Date.now();
  });
  return deviceSyncInFlight;
}
