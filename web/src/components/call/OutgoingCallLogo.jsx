import { useCallback, useMemo, useRef } from "react";
import { VlueNavLogoMark, useVlueLogoBlink } from "../VlueNavLogoMark.jsx";
import VlueCyanVerifiedSeal from "../VlueCyanVerifiedSeal.jsx";
import { OUTGOING_LOGO_TAP_HINT } from "../../lib/call/outgoingLogoLabel.js";
import RollingIdentityLabel from "./RollingIdentityLabel.jsx";
import { nativeGetScreenSize } from "../../lib/call/nativeCallControl.js";

/** 발신 중앙 로고 — 화면 정중앙 타일 (과대 금지) */
const OUTGOING_LOGO_SIZE = 48;

/**
 * 발신 통화 — BigPush 대신 화면 상하좌우 정중앙 VLUÉ 로고(흰 테두리).
 * 탭 시 눈 깜빡임 후 네이티브 expandOutgoingShowcase.
 *
 * 텍스트는 **로고 상단**에만 표시한다 (하단 「연결중...」 삭제).
 *  - VLUÉ DB 상호/이름 · 저장된 연락처 이름/상호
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
    lastY: 0
  });

  const density = useMemo(() => {
    const s = nativeGetScreenSize();
    const d = Number(s?.d) || Number(window.devicePixelRatio) || 1;
    return d > 0 ? d : 1;
  }, []);

  const canDragWindow = useMemo(() => {
    return Boolean(
      window.VlueLettering?.updateOutgoingLogoFrameDelta ||
        window.Android?.updateOutgoingLogoFrameDelta
    );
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

  const nudgeOutgoingLogoFrame = useCallback(
    (dxCssPx, dyCssPx) => {
      if (!canDragWindow) return;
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
    },
    [canDragWindow, density]
  );

  const onPointerDown = useCallback(
    (e) => {
      if (!canDragWindow) return;
      // Only drag in the Android overlay; keep default behavior on desktop/web.
      if (typeof e?.pointerId !== "number") return;
      dragRef.current.active = true;
      dragRef.current.pointerId = e.pointerId;
      // screenX/Y: window moves under the finger; clientX would invert deltas.
      dragRef.current.lastX = e.screenX ?? e.clientX ?? 0;
      dragRef.current.lastY = e.screenY ?? e.clientY ?? 0;
      draggingRef.current = false;
      try {
        e.currentTarget?.setPointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    [canDragWindow]
  );

  const onPointerMove = useCallback(
    (e) => {
      if (!dragRef.current.active) return;
      if (dragRef.current.pointerId !== e.pointerId) return;
      const x = e.screenX ?? e.clientX ?? 0;
      const y = e.screenY ?? e.clientY ?? 0;
      const dx = x - dragRef.current.lastX;
      const dy = y - dragRef.current.lastY;
      dragRef.current.lastX = x;
      dragRef.current.lastY = y;
      if (!draggingRef.current) {
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        draggingRef.current = true;
      }
      e.preventDefault?.();
      e.stopPropagation?.();
      nudgeOutgoingLogoFrame(dx, dy);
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
              title="VLUÉ 인증"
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
