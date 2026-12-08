import { useCallback, useMemo, useRef } from "react";
import { VlueNavLogoMark, useVlueLogoBlink } from "../VlueNavLogoMark.jsx";
import VlueCyanVerifiedSeal from "../VlueCyanVerifiedSeal.jsx";
import { OUTGOING_LOGO_TAP_HINT } from "../../lib/call/outgoingLogoLabel.js";
import RollingIdentityLabel from "./RollingIdentityLabel.jsx";
import { nativeGetScreenSize } from "../../lib/call/nativeCallControl.js";

/** 발신 중앙 로고 — 화면 정중앙 타일 (과대 금지) */
const OUTGOING_LOGO_SIZE = 48;

function hasBridgeDrag() {
  return Boolean(
    window.VlueLettering?.updateOutgoingLogoFrameDelta ||
      window.Android?.updateOutgoingLogoFrameDelta
  );
}

/**
 * Android WebView 터치는 screenX/Y 가 0인 경우가 많다.
 * movementX/Y → (유효한) screen → client 순으로 좌표를 고른다.
 */
function readPointerPoint(e, prev) {
  const mx = Number(e.movementX);
  const my = Number(e.movementY);
  if (Number.isFinite(mx) && Number.isFinite(my) && (mx !== 0 || my !== 0)) {
    return {
      x: (prev?.x || 0) + mx,
      y: (prev?.y || 0) + my,
      dx: mx,
      dy: my,
      mode: "movement"
    };
  }
  const sx = Number(e.screenX);
  const sy = Number(e.screenY);
  const screenAlive =
    Number.isFinite(sx) &&
    Number.isFinite(sy) &&
    (Math.abs(sx) + Math.abs(sy) > 0 || (Number(e.clientX) === 0 && Number(e.clientY) === 0));
  if (screenAlive && (sx !== 0 || sy !== 0)) {
    const x = sx;
    const y = sy;
    return {
      x,
      y,
      dx: prev ? x - prev.x : 0,
      dy: prev ? y - prev.y : 0,
      mode: "screen"
    };
  }
  const x = Number(e.clientX) || 0;
  const y = Number(e.clientY) || 0;
  return {
    x,
    y,
    dx: prev ? x - prev.x : 0,
    dy: prev ? y - prev.y : 0,
    mode: "client"
  };
}

/**
 * 발신 통화 — BigPush 대신 화면 상하좌우 정중앙 VLUE 로고(흰 테두리).
 * 탭 시 눈 깜빡임 후 네이티브 expandOutgoingShowcase.
 *
 * 텍스트는 **로고 상단**에만 표시한다 (하단 「연결중...」 삭제).
 *  - VLUE DB 상호/이름 · 저장된 연락처 이름/상호
 *  - 미등록/모르는 번호 → 「탭하여 정보확인」
 * 호스트가 `label` 을 주입하고, 비어 있으면 「탭하여 정보확인」.
 */
export default function OutgoingCallLogo({
  connected = false,
  label = "",
  labels = null,
  memberBadge = false,
  onExpand
}) {
  const rollLabels = (Array.isArray(labels) ? labels : [label])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  const topText = rollLabels[0] || OUTGOING_LOGO_TAP_HINT;
  const shownLabels = rollLabels.length ? rollLabels : [OUTGOING_LOGO_TAP_HINT];
  const { blinkSeq, triggerBlink } = useVlueLogoBlink();
  const expandingRef = useRef(false);
  const draggingRef = useRef(false);
  const dragRef = useRef({
    active: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    mode: "screen"
  });

  const density = useMemo(() => {
    const s = nativeGetScreenSize();
    const d = Number(s?.d) || Number(window.devicePixelRatio) || 1;
    return d > 0 ? d : 1;
  }, []);

  const handleTap = useCallback(() => {
    if (draggingRef.current) return;
    if (expandingRef.current) return;
    expandingRef.current = true;
    triggerBlink();
    window.setTimeout(() => {
      try {
        onExpand?.();
        window.VlueLettering?.expandOutgoingShowcase?.();
        window.Android?.expandOutgoingShowcase?.();
      } catch {
        /* ignore */
      }
      expandingRef.current = false;
    }, 420);
  }, [onExpand, triggerBlink]);

  const nudgeOutgoingLogoFrame = useCallback((dxCssPx, dyCssPx) => {
    if (!hasBridgeDrag()) return;
    const dx = Math.round((Number(dxCssPx) || 0) * density);
    const dy = Math.round((Number(dyCssPx) || 0) * density);
    if (!dx && !dy) return;
    try {
      // VlueLettering wraps Android — call only one to avoid 2× deltas.
      const bridge =
        window.VlueLettering?.updateOutgoingLogoFrameDelta ||
        window.Android?.updateOutgoingLogoFrameDelta;
      bridge?.(String(dx), String(dy));
    } catch {
      /* ignore */
    }
  }, [density]);

  const onPointerDown = useCallback((e) => {
    if (!hasBridgeDrag()) return;
    if (typeof e?.pointerId !== "number") return;
    const pt = readPointerPoint(e, null);
    dragRef.current.active = true;
    dragRef.current.pointerId = e.pointerId;
    dragRef.current.lastX = pt.x;
    dragRef.current.lastY = pt.y;
    dragRef.current.mode = pt.mode;
    draggingRef.current = false;
    try {
      e.currentTarget?.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  }, []);

  const onPointerMove = useCallback(
    (e) => {
      if (!dragRef.current.active) return;
      if (dragRef.current.pointerId !== e.pointerId) return;
      const prev = { x: dragRef.current.lastX, y: dragRef.current.lastY };
      const pt = readPointerPoint(e, prev);
      const { dx, dy } = pt;
      if (!draggingRef.current) {
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        draggingRef.current = true;
      }
      e.preventDefault?.();
      e.stopPropagation?.();
      nudgeOutgoingLogoFrame(dx, dy);
      /*
       * client 좌표: 창이 +dx 이동하면 다음 clientX 는 약 -dx 만큼 줄어든다.
       * last 를 미리 보정하지 않으면 다음 프레임에 튕긴다.
       */
      if (pt.mode === "client") {
        dragRef.current.lastX = pt.x - dx;
        dragRef.current.lastY = pt.y - dy;
      } else {
        dragRef.current.lastX = pt.x;
        dragRef.current.lastY = pt.y;
      }
      dragRef.current.mode = pt.mode;
    },
    [nudgeOutgoingLogoFrame]
  );

  const endDrag = useCallback((e) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    if (draggingRef.current) {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      // Click may still fire on some devices; keep a short guard window.
      window.setTimeout(() => {
        draggingRef.current = false;
      }, 120);
      return;
    }
    draggingRef.current = false;
  }, []);

  return (
    <div className="outgoing-call-logo" data-connected={connected ? "1" : "0"}>
      <button
        type="button"
        className="outgoing-call-logo__btn"
        aria-label={`${topText} — 탭하면 바로 열립니다`}
        style={{ touchAction: "none" }}
        onClick={handleTap}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span className="outgoing-call-logo__top">
          <RollingIdentityLabel labels={shownLabels} className="outgoing-call-logo__name" />
          {memberBadge ? (
            <VlueCyanVerifiedSeal
              size={12}
              className="outgoing-call-logo__badge"
              title="VLUE 인증"
            />
          ) : null}
        </span>
        <span className="outgoing-call-logo__mark-wrap">
          <VlueNavLogoMark
            blinkSeq={blinkSeq}
            size={OUTGOING_LOGO_SIZE}
            className="outgoing-call-logo__mark"
          />
        </span>
      </button>
    </div>
  );
}
