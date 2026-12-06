import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchSpaceHome,
  fetchSpaceHomeVisitors,
  fetchSpaceWorldBootstrap,
  GENDER_LABELS,
  HAIR_LABELS,
  OUTFIT_LABELS,
  postEnsureDefaultHome,
  putSpaceWorldCharacter,
  putSpaceWorldRegion,
  regionLabel
} from "../../lib/spaceWorldApi.js";
import { SPACE_WORLD_OPEN_EVENT } from "../../lib/spaceWorldLauncher.js";
import { createSpaceHomeVisitSession } from "../../lib/spaceWorldVisitSession.js";

const VIEW = {
  LOADING: "loading",
  REGION: "region",
  CHARACTER: "character",
  HOME_SETUP: "home_setup",
  LOBBY: "lobby",
  HOME_STAY: "home_stay",
  ERROR: "error"
};

function nextViewFromBootstrap(bootstrap) {
  const action = bootstrap?.profile?.progress?.nextAction;
  if (bootstrap?.readyForClient && bootstrap?.profile?.progress?.step === "ready") {
    return VIEW.LOBBY;
  }
  if (action === "select_region") return VIEW.REGION;
  if (action === "create_character") return VIEW.CHARACTER;
  if (action === "ensure_home") return VIEW.HOME_SETUP;
  if (action === "enter_world") return VIEW.LOBBY;
  return VIEW.REGION;
}

function CharacterPreview({ gender, hair, outfit }) {
  const tone =
    gender === "f" ? "#c4a484" : gender === "m" ? "#8b7355" : "#9aa3b2";
  return (
    <div className="sw-preview" aria-hidden>
      <div className="sw-preview__glow" />
      <div className="sw-preview__body" style={{ background: `linear-gradient(180deg, ${tone} 0%, #2a3344 100%)` }}>
        <div className="sw-preview__hair" data-hair={hair} />
        <div className="sw-preview__face" />
        <div className="sw-preview__outfit" data-outfit={outfit} />
      </div>
      <p className="sw-preview__caption">
        {GENDER_LABELS[gender] || "—"} · {HAIR_LABELS[hair] || hair} · {OUTFIT_LABELS[outfit] || outfit}
      </p>
    </div>
  );
}

export default function SpaceWorldShell() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(VIEW.LOADING);
  const [bootstrap, setBootstrap] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedRegion, setSelectedRegion] = useState("");
  const [gender, setGender] = useState("m");
  const [hair, setHair] = useState("hair_basic_short");
  const [outfit, setOutfit] = useState("outfit_basic_casual");
  const [homeDetail, setHomeDetail] = useState(null);
  const [visitorCount, setVisitorCount] = useState(0);
  const [visitorCap, setVisitorCap] = useState(null);
  const visitRef = useRef(null);
  const openLock = useRef(false);
  const ensureHomeOnceRef = useRef(false);

  const catalog = bootstrap?.characterCatalog;
  const regions = bootstrap?.regions || [];
  const genderPolicy = bootstrap?.characterGenderPolicy;
  const genderSelectable = genderPolicy?.selectable !== false && !genderPolicy?.lockedTo;

  const syncCharacterDefaults = useCallback((data) => {
    const existing = data?.profile?.characterJson;
    if (existing?.gender) {
      setGender(existing.gender);
      setHair(existing.hair || "hair_basic_short");
      setOutfit(existing.outfit || "outfit_basic_casual");
      return;
    }
    const locked = data?.characterGenderPolicy?.lockedTo;
    if (locked) setGender(locked);
    else setGender("m");
    const hairs = data?.characterCatalog?.hair || [];
    const outfits = data?.characterCatalog?.outfits || [];
    if (hairs[0]) setHair(hairs[0]);
    if (outfits[0]) setOutfit(outfits[0]);
  }, []);

  const applyBootstrap = useCallback(
    (data) => {
      setBootstrap(data);
      setSelectedRegion(data?.profile?.logicalRegionCode || data?.regions?.[0]?.code || "");
      syncCharacterDefaults(data);
      setView(nextViewFromBootstrap(data));
    },
    [syncCharacterDefaults]
  );

  const reloadBootstrap = useCallback(async () => {
    const { res, data } = await fetchSpaceWorldBootstrap();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "상태를 불러오지 못했습니다.");
    }
    applyBootstrap(data);
    return data;
  }, [applyBootstrap]);

  const closeShell = useCallback(async () => {
    if (visitRef.current) {
      await visitRef.current.leave();
      visitRef.current = null;
    }
    setOpen(false);
    setView(VIEW.LOADING);
    setError("");
    setHomeDetail(null);
    openLock.current = false;
  }, []);

  useEffect(() => {
    const onOpen = (e) => {
      if (openLock.current && open) return;
      openLock.current = true;
      setOpen(true);
      setError("");
      const detail = e?.detail;
      if (detail?.bootstrap?.ok) {
        applyBootstrap(detail.bootstrap);
      } else {
        setView(VIEW.LOADING);
        void (async () => {
          try {
            await reloadBootstrap();
          } catch (err) {
            setError(err?.message || "연결 실패");
            setView(VIEW.ERROR);
          }
        })();
      }
    };
    window.addEventListener(SPACE_WORLD_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(SPACE_WORLD_OPEN_EVENT, onOpen);
  }, [applyBootstrap, open, reloadBootstrap]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (ev) => {
      if (ev.key === "Escape") void closeShell();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeShell]);

  useEffect(() => {
    return () => {
      if (visitRef.current) visitRef.current.dispose();
    };
  }, []);

  const regionName = useMemo(
    () => regionLabel(regions, bootstrap?.profile?.logicalRegionCode || selectedRegion),
    [regions, bootstrap, selectedRegion]
  );

  const onSaveRegion = async () => {
    if (!selectedRegion || busy) return;
    setBusy(true);
    setError("");
    try {
      const { res, data } = await putSpaceWorldRegion(selectedRegion);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "지역 저장 실패");
      const next = await reloadBootstrap();
      if (next?.profile?.progress?.nextAction === "create_character") setView(VIEW.CHARACTER);
      else setView(nextViewFromBootstrap(next));
    } catch (err) {
      setError(err?.message || "지역 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const onSaveCharacter = async () => {
    if (busy) return;
    const existing = bootstrap?.profile?.characterJson;
    if (existing?.gender) {
      setView(VIEW.HOME_SETUP);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = {
        schema_version: catalog?.schemaVersion || 1,
        gender: genderPolicy?.lockedTo || gender,
        hair,
        outfit
      };
      const { res, data } = await putSpaceWorldCharacter(payload);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "캐릭터 저장 실패");
      const next = await reloadBootstrap();
      setView(VIEW.HOME_SETUP);
      if (next?.profile?.progress?.nextAction === "ensure_home") {
        /* fall through to home setup view which auto-runs */
      }
    } catch (err) {
      setError(err?.message || "캐릭터 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open || view !== VIEW.HOME_SETUP) {
      if (view !== VIEW.HOME_SETUP) ensureHomeOnceRef.current = false;
      return undefined;
    }
    if (ensureHomeOnceRef.current) return undefined;
    ensureHomeOnceRef.current = true;
    let cancelled = false;
    void (async () => {
      setBusy(true);
      setError("");
      try {
        const { res, data } = await postEnsureDefaultHome();
        if (cancelled) return;
        if (!res.ok || !data?.ok) throw new Error(data?.error || "HOME 생성 실패");
        await reloadBootstrap();
        if (!cancelled) setView(VIEW.LOBBY);
      } catch (err) {
        if (!cancelled) {
          ensureHomeOnceRef.current = false;
          setError(err?.message || "HOME 생성에 실패했습니다.");
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, view, reloadBootstrap]);

  const enterHome = async () => {
    const homeId = bootstrap?.defaultHomeId || bootstrap?.profile?.defaultHomeId;
    if (!homeId || busy) return;
    setBusy(true);
    setError("");
    try {
      const homeRes = await fetchSpaceHome(homeId);
      if (!homeRes.res.ok || !homeRes.data?.ok) {
        throw new Error(homeRes.data?.error || "HOME을 불러오지 못했습니다.");
      }
      setHomeDetail(homeRes.data.home);

      if (!visitRef.current) visitRef.current = createSpaceHomeVisitSession();
      const joined = await visitRef.current.join(homeId);
      if (!joined.ok) throw new Error(joined.error || "입장 실패");
      setVisitorCount(joined.data?.visitorCount ?? 0);
      setVisitorCap(joined.data?.visitorCap ?? null);

      const vis = await fetchSpaceHomeVisitors(homeId);
      if (vis.res.ok && vis.data?.ok) {
        setVisitorCount(vis.data.visitorCount);
        setVisitorCap(vis.data.visitorCap);
      }
      setView(VIEW.HOME_STAY);
    } catch (err) {
      setError(err?.message || "HOME 입장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const leaveHomeStay = async () => {
    setBusy(true);
    try {
      if (visitRef.current) {
        await visitRef.current.leave();
        visitRef.current = null;
      }
      setHomeDetail(null);
      setView(VIEW.LOBBY);
    } finally {
      setBusy(false);
    }
  };

  const retryLoad = async () => {
    setBusy(true);
    setError("");
    setView(VIEW.LOADING);
    try {
      await reloadBootstrap();
    } catch (err) {
      setError(err?.message || "재시도 실패");
      setView(VIEW.ERROR);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const character = bootstrap?.profile?.characterJson;
  const home = bootstrap?.defaultHome;

  return (
    <div className="sw-shell" role="dialog" aria-modal="true" aria-label="SPACE WORLD">
      <style>{SPACE_WORLD_CSS}</style>
      <div className="sw-shell__bg" />
      <div className="sw-shell__grid" />
      <header className="sw-shell__header">
        <div>
          <p className="sw-shell__eyebrow">VLUE · SPACE WORLD</p>
          <h1 className="sw-shell__title">SPACE WORLD</h1>
        </div>
        <button type="button" className="sw-btn sw-btn--ghost" onClick={() => void closeShell()} disabled={busy}>
          나가기
        </button>
      </header>

      <main className="sw-shell__main">
        {error ? (
          <p className="sw-error" role="alert">
            {error}
          </p>
        ) : null}

        {view === VIEW.LOADING ? (
          <section className="sw-panel sw-panel--center">
            <p className="sw-muted">세계를 불러오는 중…</p>
          </section>
        ) : null}

        {view === VIEW.ERROR ? (
          <section className="sw-panel sw-panel--center">
            <p className="sw-muted">연결에 문제가 있습니다.</p>
            <button type="button" className="sw-btn sw-btn--primary" onClick={() => void retryLoad()} disabled={busy}>
              다시 시도
            </button>
          </section>
        ) : null}

        {view === VIEW.REGION ? (
          <section className="sw-panel">
            <h2 className="sw-panel__title">지역 선택</h2>
            <p className="sw-panel__lead">입장할 SPACE WORLD 구역을 고르세요. 논리적 월드이며 물리 서버와 무관합니다.</p>
            <div className="sw-region-list">
              {regions.map((r) => (
                <button
                  key={r.code}
                  type="button"
                  className={`sw-region ${selectedRegion === r.code ? "is-active" : ""}`}
                  onClick={() => setSelectedRegion(r.code)}
                  disabled={busy}
                >
                  <span className="sw-region__name">{r.labelKo}</span>
                  <span className="sw-region__code">{r.code}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="sw-btn sw-btn--primary"
              onClick={() => void onSaveRegion()}
              disabled={busy || !selectedRegion}
            >
              {busy ? "저장 중…" : "이 지역으로 시작"}
            </button>
          </section>
        ) : null}

        {view === VIEW.CHARACTER ? (
          <section className="sw-panel sw-panel--split">
            <div>
              <h2 className="sw-panel__title">캐릭터 생성</h2>
              <p className="sw-panel__lead">
                {character?.gender
                  ? "이미 생성된 캐릭터입니다. 외형은 이후 꾸미기에서 확장됩니다."
                  : genderPolicy?.lockedTo
                    ? "본인인증 성별에 맞춰 캐릭터가 고정됩니다."
                    : "성별·헤어·의상을 선택하세요."}
              </p>

              {!character?.gender ? (
                <>
                  <fieldset className="sw-field" disabled={busy || !genderSelectable}>
                    <legend>성별</legend>
                    <div className="sw-chips">
                      {(genderSelectable ? catalog?.genders || ["m", "f", "n"] : [genderPolicy?.lockedTo || gender]).map(
                        (g) => (
                          <button
                            key={g}
                            type="button"
                            className={`sw-chip ${gender === g ? "is-active" : ""}`}
                            onClick={() => setGender(g)}
                          >
                            {GENDER_LABELS[g] || g}
                          </button>
                        )
                      )}
                    </div>
                  </fieldset>

                  <fieldset className="sw-field" disabled={busy}>
                    <legend>헤어</legend>
                    <div className="sw-chips">
                      {(catalog?.hair || []).map((h) => (
                        <button
                          key={h}
                          type="button"
                          className={`sw-chip ${hair === h ? "is-active" : ""}`}
                          onClick={() => setHair(h)}
                        >
                          {HAIR_LABELS[h] || h}
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="sw-field" disabled={busy}>
                    <legend>의상</legend>
                    <div className="sw-chips">
                      {(catalog?.outfits || []).map((o) => (
                        <button
                          key={o}
                          type="button"
                          className={`sw-chip ${outfit === o ? "is-active" : ""}`}
                          onClick={() => setOutfit(o)}
                        >
                          {OUTFIT_LABELS[o] || o}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </>
              ) : null}

              <button type="button" className="sw-btn sw-btn--primary" onClick={() => void onSaveCharacter()} disabled={busy}>
                {busy ? "저장 중…" : character?.gender ? "다음" : "캐릭터 확정"}
              </button>
            </div>
            <CharacterPreview
              gender={character?.gender || genderPolicy?.lockedTo || gender}
              hair={character?.hair || hair}
              outfit={character?.outfit || outfit}
            />
          </section>
        ) : null}

        {view === VIEW.HOME_SETUP ? (
          <section className="sw-panel sw-panel--center">
            <h2 className="sw-panel__title">기본 HOME 준비</h2>
            <p className="sw-panel__lead">동일한 기본 테마의 SPACE HOME을 준비합니다.</p>
            <p className="sw-muted">{busy ? "생성 중…" : error ? "다시 시도해 주세요." : "완료 대기"}</p>
            {error ? (
              <button
                type="button"
                className="sw-btn sw-btn--primary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setView(VIEW.LOADING);
                  window.setTimeout(() => setView(VIEW.HOME_SETUP), 0);
                }}
              >
                다시 시도
              </button>
            ) : null}
          </section>
        ) : null}

        {view === VIEW.LOBBY ? (
          <section className="sw-panel">
            <h2 className="sw-panel__title">대기 공간</h2>
            <p className="sw-panel__lead">3D HOME은 곧 연결됩니다. 지금은 프로필과 HOME 상태를 확인하세요.</p>
            <div className="sw-stats">
              <div>
                <span className="sw-stats__label">지역</span>
                <strong>{regionName}</strong>
              </div>
              <div>
                <span className="sw-stats__label">캐릭터</span>
                <strong>
                  {character
                    ? `${GENDER_LABELS[character.gender] || character.gender} · ${HAIR_LABELS[character.hair] || character.hair}`
                    : "—"}
                </strong>
              </div>
              <div>
                <span className="sw-stats__label">HOME</span>
                <strong>{home?.themeId || "basic_v1"}</strong>
                <span className="sw-stats__sub">{home?.visibility || "private"} · {bootstrap?.defaultHomeId?.slice(0, 8)}…</span>
              </div>
            </div>
            <div className="sw-actions">
              <button type="button" className="sw-btn sw-btn--primary" onClick={() => void enterHome()} disabled={busy || !bootstrap?.defaultHomeId}>
                {busy ? "입장 중…" : "내 HOME 입장"}
              </button>
              <button type="button" className="sw-btn sw-btn--ghost" onClick={() => void closeShell()} disabled={busy}>
                SPACE WORLD 나가기
              </button>
            </div>
          </section>
        ) : null}

        {view === VIEW.HOME_STAY ? (
          <section className="sw-panel">
            <h2 className="sw-panel__title">내 SPACE HOME</h2>
            <p className="sw-panel__lead">임시 체류 공간입니다. 방문 세션이 연결되어 있습니다.</p>
            <div className="sw-home-stage">
              <div className="sw-home-stage__room" />
              <div className="sw-home-stage__meta">
                <p>
                  테마 <strong>{homeDetail?.themeId || home?.themeId}</strong>
                </p>
                <p>
                  공개 <strong>{homeDetail?.visibility || home?.visibility}</strong>
                </p>
                <p>
                  접속{" "}
                  <strong>
                    {visitorCount}
                    {visitorCap != null ? ` / ${visitorCap}` : ""}
                  </strong>
                </p>
              </div>
            </div>
            <div className="sw-actions">
              <button type="button" className="sw-btn sw-btn--primary" onClick={() => void leaveHomeStay()} disabled={busy}>
                HOME에서 나가기
              </button>
              <button type="button" className="sw-btn sw-btn--ghost" onClick={() => void closeShell()} disabled={busy}>
                SPACE WORLD 나가기
              </button>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}

const SPACE_WORLD_CSS = `
.sw-shell {
  --sw-ink: #e8eef7;
  --sw-muted: #9aabc0;
  --sw-line: rgba(180, 210, 240, 0.18);
  --sw-accent: #5ec4c8;
  --sw-accent-2: #c9a227;
  position: fixed;
  inset: 0;
  z-index: 1000100;
  display: flex;
  flex-direction: column;
  color: var(--sw-ink);
  font-family: "Noto Sans KR", Pretendard, "Apple SD Gothic Neo", sans-serif;
  letter-spacing: -0.02em;
}
.sw-shell__bg {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(1200px 600px at 20% -10%, rgba(64, 140, 160, 0.35), transparent 55%),
    radial-gradient(900px 500px at 90% 20%, rgba(40, 70, 110, 0.45), transparent 50%),
    linear-gradient(165deg, #0a121c 0%, #121c2a 42%, #0d1520 100%);
}
.sw-shell__grid {
  position: absolute;
  inset: 0;
  opacity: 0.22;
  background-image:
    linear-gradient(rgba(120, 170, 200, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(120, 170, 200, 0.08) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: linear-gradient(180deg, #000 0%, transparent 85%);
  pointer-events: none;
}
.sw-shell__header, .sw-shell__main {
  position: relative;
  z-index: 1;
}
.sw-shell__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: calc(16px + env(safe-area-inset-top, 0px)) 20px 8px;
}
.sw-shell__eyebrow {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--sw-accent);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.sw-shell__title {
  margin: 4px 0 0;
  font-family: "Noto Serif KR", "Nanum Myeongjo", serif;
  font-size: clamp(28px, 5vw, 40px);
  font-weight: 700;
  line-height: 1.1;
}
.sw-shell__main {
  flex: 1;
  overflow: auto;
  padding: 8px 16px calc(24px + env(safe-area-inset-bottom, 0px));
  display: flex;
  justify-content: center;
}
.sw-panel {
  width: min(720px, 100%);
  margin-top: 8px;
  padding: 22px 20px 24px;
  border: 1px solid var(--sw-line);
  border-radius: 20px;
  background: linear-gradient(160deg, rgba(18, 28, 42, 0.88), rgba(12, 18, 28, 0.92));
  backdrop-filter: blur(10px);
  animation: sw-fade 280ms ease;
}
.sw-panel--center { text-align: center; }
.sw-panel--split {
  display: grid;
  gap: 20px;
}
@media (min-width: 720px) {
  .sw-panel--split { grid-template-columns: 1.1fr 0.9fr; align-items: start; }
}
.sw-panel__title {
  margin: 0;
  font-family: "Noto Serif KR", serif;
  font-size: 22px;
  font-weight: 700;
}
.sw-panel__lead {
  margin: 8px 0 18px;
  color: var(--sw-muted);
  font-size: 14px;
  line-height: 1.55;
}
.sw-muted { color: var(--sw-muted); font-size: 14px; }
.sw-error {
  width: min(720px, 100%);
  margin: 0 auto 10px;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(180, 60, 60, 0.25);
  border: 1px solid rgba(255, 140, 140, 0.35);
  color: #ffd4d4;
  font-size: 13px;
  font-weight: 600;
}
.sw-region-list { display: grid; gap: 10px; margin-bottom: 18px; }
.sw-region {
  text-align: left;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--sw-line);
  background: rgba(255,255,255,0.03);
  color: inherit;
  cursor: pointer;
}
.sw-region.is-active {
  border-color: rgba(94, 196, 200, 0.65);
  background: rgba(94, 196, 200, 0.12);
}
.sw-region__name { display: block; font-weight: 700; font-size: 16px; }
.sw-region__code { display: block; margin-top: 4px; font-size: 11px; color: var(--sw-muted); }
.sw-field { border: 0; margin: 0 0 14px; padding: 0; }
.sw-field legend { font-size: 12px; font-weight: 700; color: var(--sw-muted); margin-bottom: 8px; }
.sw-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sw-chip {
  border: 1px solid var(--sw-line);
  background: rgba(255,255,255,0.04);
  color: inherit;
  border-radius: 999px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}
.sw-chip.is-active {
  border-color: rgba(201, 162, 39, 0.7);
  background: rgba(201, 162, 39, 0.16);
}
.sw-btn {
  border: 0;
  border-radius: 999px;
  padding: 12px 18px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.sw-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.sw-btn--primary {
  background: linear-gradient(120deg, #4aa8ad, #2f7f92);
  color: #f4fbff;
}
.sw-btn--ghost {
  background: transparent;
  color: var(--sw-ink);
  border: 1px solid var(--sw-line);
}
.sw-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
.sw-stats {
  display: grid;
  gap: 12px;
  grid-template-columns: 1fr;
}
@media (min-width: 560px) {
  .sw-stats { grid-template-columns: repeat(3, 1fr); }
}
.sw-stats > div {
  padding: 14px;
  border-radius: 14px;
  border: 1px solid var(--sw-line);
  background: rgba(255,255,255,0.03);
}
.sw-stats__label { display: block; font-size: 11px; color: var(--sw-muted); margin-bottom: 6px; }
.sw-stats strong { font-size: 15px; }
.sw-stats__sub { display: block; margin-top: 4px; font-size: 11px; color: var(--sw-muted); }
.sw-preview { position: relative; min-height: 220px; display: flex; flex-direction: column; align-items: center; }
.sw-preview__glow {
  position: absolute; width: 160px; height: 160px; border-radius: 50%;
  background: radial-gradient(circle, rgba(94,196,200,0.35), transparent 70%);
  top: 24px;
}
.sw-preview__body {
  position: relative;
  width: 120px; height: 180px; border-radius: 60px 60px 28px 28px;
  margin-top: 16px;
  box-shadow: 0 20px 40px rgba(0,0,0,0.35);
}
.sw-preview__hair {
  position: absolute; left: 18px; right: 18px; top: 8px; height: 36px;
  border-radius: 40px 40px 8px 8px; background: #1c2430;
}
.sw-preview__hair[data-hair="hair_basic_medium"] { height: 48px; }
.sw-preview__hair[data-hair="hair_basic_long"] { height: 64px; border-radius: 40px 40px 18px 18px; }
.sw-preview__face {
  position: absolute; left: 34px; right: 34px; top: 48px; height: 44px;
  border-radius: 20px; background: rgba(255,255,255,0.18);
}
.sw-preview__outfit {
  position: absolute; left: 16px; right: 16px; bottom: 18px; height: 64px;
  border-radius: 12px; background: rgba(40, 90, 110, 0.85);
}
.sw-preview__outfit[data-outfit="outfit_basic_smart"] { background: rgba(50, 60, 90, 0.9); }
.sw-preview__outfit[data-outfit="outfit_basic_sport"] { background: rgba(40, 110, 90, 0.9); }
.sw-preview__caption { margin-top: 14px; font-size: 12px; color: var(--sw-muted); text-align: center; }
.sw-home-stage {
  border-radius: 16px; overflow: hidden; border: 1px solid var(--sw-line);
}
.sw-home-stage__room {
  height: min(36vh, 260px);
  background:
    linear-gradient(180deg, rgba(20,40,55,0.2), rgba(8,12,18,0.55)),
    radial-gradient(ellipse at 50% 80%, rgba(94,196,200,0.2), transparent 55%),
    linear-gradient(135deg, #1a2736, #0e1620 60%, #182433);
}
.sw-home-stage__meta {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
  padding: 12px 14px; font-size: 13px; color: var(--sw-muted);
}
.sw-home-stage__meta strong { color: var(--sw-ink); }
@keyframes sw-fade {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
`;
