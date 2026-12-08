import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpaceHomeLivingRoomRenderer } from "./SpaceHomeLivingRoomRenderer.js";
import { ZONES } from "./homeBlueprint.js";
import { listVariantsForKind } from "./furnitureCatalog.js";
import { EXTERIOR_TECH_NOTES, listExteriorRegions } from "./exteriors/registry.js";
import { SPACE_HOME_LIVING_LAB_PATH } from "./spaceHomeLivingLabRoute.js";

const SAMPLE_CHAT = [
  { id: "m1", who: "방문객·하늘", text: "창밖 야경이 정말 예쁘네요!", at: "18:02" },
  { id: "m2", who: "나", text: "어서 와요. 거실에서 잠시 쉬어요.", at: "18:03" }
];

const SAMPLE_GUESTBOOK = [
  { id: "g1", who: "미나", body: "따뜻한 조명 분위기가 좋아요.", at: "어제" },
  { id: "g2", who: "준호", body: "다음에 또 놀러올게요!", at: "오늘" }
];

function readLocalCharacter() {
  try {
    const raw = localStorage.getItem("vlue_space_character_json");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function SpaceHomeLivingLabApp() {
  const hostRef = useRef(null);
  const engineRef = useRef(null);
  const chatInputRef = useRef(null);

  const [stats, setStats] = useState({ webgl2: false, firstFrameMs: null, fps: 0, fpsMin: 0, fpsSamples: [] });
  const [zoneId, setZoneId] = useState("living");
  const [lighting, setLighting] = useState("dusk");
  const [chatOn, setChatOn] = useState(false);
  const [messages, setMessages] = useState(SAMPLE_CHAT);
  const [chatDraft, setChatDraft] = useState("");
  const [musicOn, setMusicOn] = useState(false);
  const [musicVol, setMusicVol] = useState(0.4);
  const [pop, setPop] = useState(""); // music | light | null
  const [modal, setModal] = useState(""); // intro | invite | guestbook | furniture | null
  const [guestbook, setGuestbook] = useState(SAMPLE_GUESTBOOK);
  const [gbDraft, setGbDraft] = useState("");
  const [inviteMsg, setInviteMsg] = useState("");
  const [furnitureList, setFurnitureList] = useState([]);
  const [statsOpen, setStatsOpen] = useState(false);
  const [error, setError] = useState("");
  const [characterSource, setCharacterSource] = useState("fallback");
  const [hudReady, setHudReady] = useState(false);

  const inputBlockedRef = useRef(false);
  inputBlockedRef.current = Boolean(modal) || Boolean(pop);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const characterJson = readLocalCharacter();
    setCharacterSource(characterJson ? "localStorage" : "fallback");

    let engine;
    try {
      engine = new SpaceHomeLivingRoomRenderer(host, {
        exteriorRegionCode: "korea_central_v1",
        characterJson,
        getInputEnabled: () => {
          const tag = document.activeElement?.tagName;
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
          return !inputBlockedRef.current;
        },
        onStats: (s) => setStats(s)
      });
      engineRef.current = engine;
      setFurnitureList(engine.listFurniture());
      setZoneId(engine.getZoneId());
      setHudReady(true);
      setError("");
    } catch (err) {
      setError(err?.message || "WebGL 초기화 실패");
      return undefined;
    }
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once
  }, []);

  const zoneLabel = useMemo(
    () => ZONES.find((z) => z.id === zoneId)?.labelKo || zoneId,
    [zoneId]
  );

  const avgFps = useMemo(() => {
    const s = stats.fpsSamples || [];
    if (!s.length) return stats.fps;
    return Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10;
  }, [stats]);

  const goZone = async (id) => {
    const eng = engineRef.current;
    if (!eng) return;
    setZoneId(id);
    await eng.goToZone(id);
  };

  const applyLight = (mode) => {
    setLighting(mode);
    engineRef.current?.setLightingMode(mode);
    setPop("");
  };

  const sendChat = () => {
    if (!chatOn) return;
    const text = chatDraft.trim();
    if (!text) return;
    const now = new Date();
    const at = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setMessages((prev) => [...prev, { id: `m_${Date.now()}`, who: "나", text, at }]);
    setChatDraft("");
  };

  const copyInvite = async () => {
    const link = `${window.location.origin}${SPACE_HOME_LIVING_LAB_PATH}?invite=demo`;
    try {
      await navigator.clipboard.writeText(link);
      setInviteMsg("초대 링크가 복사되었습니다. (로컬 목)");
    } catch {
      setInviteMsg(link);
    }
  };

  const addGuestbook = () => {
    const body = gbDraft.trim();
    if (!body) return;
    setGuestbook((prev) => [{ id: `g_${Date.now()}`, who: "나", body, at: "방금" }, ...prev]);
    setGbDraft("");
  };

  const swapFurniture = (furnitureId, variantId) => {
    const ok = engineRef.current?.replaceFurniture(furnitureId, variantId);
    if (ok) setFurnitureList(engineRef.current.listFurniture());
  };

  const toggleMusic = useCallback(() => {
    setMusicOn((v) => !v);
    // 외부 오디오 파일 없이 안전 no-op (Web Audio 톤은 선택)
  }, []);

  // 음악 ON 시 짧은 무음 Oscillator 비프 대신 gain 0 노드로 오류만 방지
  useEffect(() => {
    if (!musicOn) return undefined;
    let ctx;
    let osc;
    let gain;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return undefined;
      ctx = new AC();
      osc = ctx.createOscillator();
      gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, musicVol)) * 0.03;
      osc.frequency.value = 220;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
    } catch {
      /* ignore */
    }
    return () => {
      try {
        osc?.stop();
        ctx?.close();
      } catch {
        /* ignore */
      }
    };
  }, [musicOn, musicVol]);

  return (
    <div className="shlab">
      <style>{SHLAB_CSS}</style>
      <div ref={hostRef} className="shlab__viewport" />

      {/* —— Top HUD —— */}
      <header className="shlab__top">
        <div className="shlab__brand">
          <span className="shlab__badge">VLUE SPACE HOME</span>
          <strong className="shlab__zone">{zoneLabel}</strong>
          <button type="button" className="shlab__chip" onClick={() => setStatsOpen((v) => !v)}>
            {statsOpen ? "성능 접기" : "성능"}
          </button>
          {statsOpen ? (
            <div className="shlab__stats">
              <span>WebGL2 {stats.webgl2 ? "OK" : "NO"}</span>
              <span>첫프레임 {stats.firstFrameMs ?? "…"}ms</span>
              <span>FPS {stats.fps || "—"}</span>
              <span>평균 {avgFps || "—"}</span>
              <span>최저 {stats.fpsMin || "—"}</span>
            </div>
          ) : null}
        </div>
        <div className="shlab__topActions">
          <button type="button" className={`shlab__iconBtn ${pop === "music" ? "is-on" : ""}`} onClick={() => setPop(pop === "music" ? "" : "music")} title="음악">
            ♪
          </button>
          <button type="button" className={`shlab__iconBtn ${pop === "light" ? "is-on" : ""}`} onClick={() => setPop(pop === "light" ? "" : "light")} title="조명">
            ✦
          </button>
          <button type="button" className={`shlab__iconBtn ${chatOn ? "is-on" : ""}`} onClick={() => setChatOn((v) => !v)} title="채팅">
            💬
          </button>
          <button type="button" className="shlab__iconBtn" onClick={() => setModal("furniture")} title="가구">
            ▦
          </button>
          <button
            type="button"
            className="shlab__iconBtn"
            title="나가기"
            onClick={() => {
              window.location.href = "/";
            }}
          >
            ✕
          </button>
        </div>
      </header>

      {pop === "music" ? (
        <div className="shlab__popover shlab__popover--top">
          <p>BGM (프로토타입)</p>
          <button type="button" className="shlab__pill" onClick={toggleMusic}>
            {musicOn ? "음악 OFF" : "음악 ON"}
          </button>
          <label className="shlab__vol">
            볼륨
            <input type="range" min="0" max="1" step="0.05" value={musicVol} onChange={(e) => setMusicVol(Number(e.target.value))} />
          </label>
          <p className="shlab__hintTiny">외부 오디오 파일 없음 · Web Audio fallback</p>
        </div>
      ) : null}

      {pop === "light" ? (
        <div className="shlab__popover shlab__popover--top">
          <p>조명 조절</p>
          {[
            ["day", "주간"],
            ["dusk", "황혼"],
            ["night", "야간 무드"]
          ].map(([id, label]) => (
            <button key={id} type="button" className={`shlab__pill ${lighting === id ? "is-on" : ""}`} onClick={() => applyLight(id)}>
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {/* —— Right Chat —— */}
      {chatOn ? (
        <aside className="shlab__chat" onPointerDown={(e) => e.stopPropagation()}>
          <header>
            <strong>실시간 소통</strong>
            <span>로컬 목</span>
          </header>
          <div className="shlab__chatList">
            {messages.map((m) => (
              <div key={m.id} className={`shlab__msg ${m.who === "나" ? "is-me" : ""}`}>
                <em>{m.who}</em>
                <p>{m.text}</p>
                <small>{m.at}</small>
              </div>
            ))}
          </div>
          <form
            className="shlab__chatForm"
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
          >
            <input
              ref={chatInputRef}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="메시지 입력…"
              maxLength={200}
            />
            <button type="submit">전송</button>
          </form>
        </aside>
      ) : null}

      {/* —— Bottom Dock —— */}
      <nav className="shlab__dock" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => setModal("intro")}>
          <span>⌂</span>소개
        </button>
        {ZONES.map((z) => (
          <button key={z.id} type="button" className={zoneId === z.id ? "is-on" : ""} onClick={() => void goZone(z.id)}>
            <span>●</span>
            {z.labelKo}
          </button>
        ))}
        <button type="button" onClick={() => { setModal("invite"); void copyInvite(); }}>
          <span>↗</span>초대
        </button>
        <button type="button" onClick={() => setModal("guestbook")}>
          <span>✎</span>방명록
        </button>
      </nav>

      {/* —— Modals —— */}
      {modal === "intro" ? (
        <div className="shlab__modal" onPointerDown={(e) => e.stopPropagation()}>
          <h2>HOME 소개</h2>
          <p>모던 컴팩트 아파트 v2 · 거실 통창 중심 · 방 1 · 주방 · 욕실</p>
          <p>조명: {lighting} · 구역: {zoneLabel}</p>
          <p>창밖: {listExteriorRegions()[0]?.labelKo} ({EXTERIOR_TECH_NOTES.chosen})</p>
          <p>
            캐릭터:{" "}
            {characterSource === "localStorage"
              ? "로컬 로드아웃 대기 (스킨드 모델 미적용)"
              : "스킨드 GLB 도입 대기 · 스케일 프록시만 표시"}
          </p>
          <p>확장 슬롯: 테라스·방2 (잠금)</p>
          <button type="button" className="shlab__pill" onClick={() => setModal("")}>
            닫기
          </button>
        </div>
      ) : null}

      {modal === "invite" ? (
        <div className="shlab__modal" onPointerDown={(e) => e.stopPropagation()}>
          <h2>친구 초대</h2>
          <p>로컬 목 초대입니다. 서버 전송 없음.</p>
          <p className="shlab__mono">{inviteMsg || "복사 중…"}</p>
          <button type="button" className="shlab__pill" onClick={() => void copyInvite()}>
            다시 복사
          </button>
          <button type="button" className="shlab__pill" onClick={() => setModal("")}>
            닫기
          </button>
        </div>
      ) : null}

      {modal === "guestbook" ? (
        <div className="shlab__modal shlab__modal--wide" onPointerDown={(e) => e.stopPropagation()}>
          <h2>방명록</h2>
          <ul className="shlab__gb">
            {guestbook.map((g) => (
              <li key={g.id}>
                <strong>{g.who}</strong> <span>{g.at}</span>
                <p>{g.body}</p>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addGuestbook();
            }}
          >
            <input value={gbDraft} onChange={(e) => setGbDraft(e.target.value)} placeholder="방명록 남기기" maxLength={120} />
            <button type="submit">등록</button>
          </form>
          <button type="button" className="shlab__pill" onClick={() => setModal("")}>
            닫기
          </button>
        </div>
      ) : null}

      {modal === "furniture" ? (
        <div className="shlab__modal shlab__modal--wide" onPointerDown={(e) => e.stopPropagation()}>
          <h2>가구 교체 (로컬)</h2>
          <div className="shlab__furnList">
            {furnitureList.map((f) => (
              <div key={f.id} className="shlab__furnRow">
                <div>
                  <strong>{f.labelKo}</strong>
                  <span>
                    {f.zone} · {f.kind}
                  </span>
                </div>
                <select
                  value={f.variantId}
                  onChange={(e) => swapFurniture(f.id, e.target.value)}
                >
                  {listVariantsForKind(f.kind).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.labelKo}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <button type="button" className="shlab__pill" onClick={() => setModal("")}>
            닫기
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="shlab__error" role="alert">
          {error}
        </p>
      ) : null}

      {!hudReady ? <p className="shlab__boot">공간을 준비하는 중…</p> : null}
    </div>
  );
}

const SHLAB_CSS = `
.shlab{position:fixed;inset:0;background:#070b12;color:#eef3f8;font-family:"Noto Sans KR",Pretendard,system-ui,sans-serif;overflow:hidden}
.shlab__viewport{position:absolute;inset:0}
.shlab__canvas{display:block;width:100%;height:100%;touch-action:none}
.shlab__top{position:absolute;top:0;left:0;right:0;z-index:5;display:flex;justify-content:space-between;gap:10px;padding:calc(10px + env(safe-area-inset-top,0px)) 12px 8px;pointer-events:none;background:linear-gradient(180deg,rgba(7,11,18,.55),transparent)}
.shlab__brand,.shlab__topActions{pointer-events:auto;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.shlab__badge{font-size:10px;letter-spacing:.12em;font-weight:800;color:#7ec8c4;border:1px solid rgba(126,200,196,.35);border-radius:999px;padding:4px 8px;background:rgba(10,18,28,.45)}
.shlab__zone{font-family:"Noto Serif KR",serif;font-size:16px}
.shlab__chip,.shlab__iconBtn,.shlab__pill{border:1px solid rgba(160,190,220,.25);background:rgba(12,18,28,.55);color:inherit;border-radius:999px;padding:7px 10px;font-size:12px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px)}
.shlab__iconBtn{width:36px;height:36px;padding:0;display:grid;place-items:center}
.shlab__iconBtn.is-on,.shlab__pill.is-on{border-color:rgba(126,200,196,.7);background:rgba(94,196,200,.18)}
.shlab__stats{display:flex;flex-wrap:wrap;gap:4px}
.shlab__stats span{font-size:10px;padding:3px 7px;border-radius:999px;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.12)}
.shlab__popover{position:absolute;top:58px;right:12px;z-index:6;width:min(240px,calc(100% - 24px));padding:12px;border-radius:14px;background:rgba(10,16,24,.82);border:1px solid rgba(160,190,220,.22);backdrop-filter:blur(10px);display:flex;flex-direction:column;gap:8px}
.shlab__popover p{margin:0;font-size:12px;font-weight:700}
.shlab__vol{display:flex;flex-direction:column;gap:4px;font-size:11px}
.shlab__hintTiny{font-size:10px!important;color:#93a4b8!important;font-weight:500!important}
.shlab__chat{position:absolute;top:64px;right:12px;bottom:86px;width:min(300px,42vw);z-index:4;display:flex;flex-direction:column;border-radius:16px;background:rgba(10,16,24,.72);border:1px solid rgba(160,190,220,.2);backdrop-filter:blur(10px);overflow:hidden}
.shlab__chat header{display:flex;justify-content:space-between;padding:10px 12px;font-size:12px;border-bottom:1px solid rgba(255,255,255,.08)}
.shlab__chat header span{color:#93a4b8}
.shlab__chatList{flex:1;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
.shlab__msg{padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.05);font-size:12px}
.shlab__msg.is-me{background:rgba(94,196,200,.15);align-self:flex-end}
.shlab__msg em{font-style:normal;font-weight:800;font-size:11px}
.shlab__msg p{margin:4px 0;line-height:1.4}
.shlab__msg small{color:#93a4b8}
.shlab__chatForm{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(255,255,255,.08)}
.shlab__chatForm input,.shlab__modal input{flex:1;border-radius:10px;border:1px solid rgba(160,190,220,.25);background:rgba(0,0,0,.25);color:inherit;padding:8px 10px}
.shlab__chatForm button,.shlab__modal form button{border:0;border-radius:10px;padding:8px 12px;background:#3d8f94;color:#fff;font-weight:800;cursor:pointer}
.shlab__dock{position:absolute;left:50%;bottom:calc(12px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:5;display:flex;gap:4px;padding:6px;border-radius:18px;background:rgba(10,16,24,.7);border:1px solid rgba(160,190,220,.22);backdrop-filter:blur(10px);max-width:calc(100% - 16px);overflow:auto}
.shlab__dock button{pointer-events:auto;min-width:56px;border:0;background:transparent;color:inherit;font-size:10px;font-weight:700;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 8px;border-radius:12px;cursor:pointer}
.shlab__dock button span{font-size:14px;opacity:.9}
.shlab__dock button.is-on{background:rgba(94,196,200,.2)}
.shlab__modal{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:8;width:min(360px,calc(100% - 24px));padding:16px;border-radius:16px;background:rgba(10,16,24,.9);border:1px solid rgba(160,190,220,.25);backdrop-filter:blur(12px);display:flex;flex-direction:column;gap:10px}
.shlab__modal--wide{width:min(440px,calc(100% - 24px));max-height:70vh;overflow:auto}
.shlab__modal h2{margin:0;font-family:"Noto Serif KR",serif;font-size:18px}
.shlab__modal p{margin:0;font-size:13px;color:#c5d0dc;line-height:1.45}
.shlab__mono{font-family:ui-monospace,monospace;font-size:11px;word-break:break-all}
.shlab__gb{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.shlab__gb li{padding:8px;border-radius:10px;background:rgba(255,255,255,.04);font-size:12px}
.shlab__gb p{margin:4px 0 0;color:#e8eef6}
.shlab__furnList{display:flex;flex-direction:column;gap:8px}
.shlab__furnRow{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:12px}
.shlab__furnRow span{display:block;color:#93a4b8;font-size:10px}
.shlab__furnRow select{max-width:160px;background:#121a24;color:inherit;border-radius:8px;border:1px solid rgba(160,190,220,.25);padding:4px}
.shlab__error{position:absolute;left:16px;right:16px;top:40%;padding:12px;border-radius:12px;background:rgba(120,30,30,.85);text-align:center;font-weight:700;z-index:9}
.shlab__boot{position:absolute;inset:0;display:grid;place-items:center;z-index:3;pointer-events:none;color:#93a4b8}
@media (max-width:720px){
  .shlab__chat{left:12px;right:12px;width:auto;top:auto;bottom:78px;max-height:38vh}
  .shlab__dock{gap:2px}
  .shlab__dock button{min-width:48px;font-size:9px}
  .shlab__top{flex-direction:column;align-items:flex-start}
}
`;
