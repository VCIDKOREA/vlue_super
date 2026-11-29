import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import ShowcaseCallCarousel from "./ShowcaseCallCarousel.jsx";
import LetteringDigitalReception from "../LetteringDigitalReception.jsx";
import { createDefaultShowcaseStyle } from "../../lib/showcase/showcaseStyleStorage.js";
import { isPaidLetteringTier } from "../../lib/letteringMembership.js";
import { hasShowcaseBgmConfigured } from "../../lib/showcase/showcaseBgmPresets.js";
import { extractShowcaseCoverUrl } from "../../lib/showcase/showcaseCover.js";
import { apiUrl } from "../../lib/apiBase.js";

function styleHasMedia(style) {
  if (!style || typeof style !== "object") return false;
  if (hasShowcaseBgmConfigured(style)) return true;
  if (extractShowcaseCoverUrl(style)) return true;
  const pages = Array.isArray(style.pages) ? style.pages : [];
  if (
    pages.some((p) => {
      if (!p || typeof p !== "object") return false;
      const photos = p?.gallery?.photos || p?.photos || [];
      return Array.isArray(photos) && photos.some((ph) => String(ph?.url || "").startsWith("http"));
    })
  ) {
    return true;
  }
  const gallery = style.gallery;
  const photos = gallery?.photos;
  if (Array.isArray(photos) && photos.some((ph) => String(ph?.url || "").startsWith("http"))) return true;
  const shortVideoUrl =
    gallery &&
    typeof gallery === "object" &&
    gallery.shortVideo &&
    typeof gallery.shortVideo === "object" &&
    !Array.isArray(gallery.shortVideo)
      ? String(gallery.shortVideo.videoUrl || "").trim()
      : "";
  return Boolean(shortVideoUrl);
}

/**
 * 카톡·공개 링크 전용 — 유료면 디지털인증명함 1페이지 + 쇼케이스, 없으면 명함만
 * onClose: X 닫기 → 가입 유도(간단 프로필)로. 링크 재진입 시 부모가 풀뷰를 다시 연다.
 */
export default function PublicShowcaseStage({ card, onToast, onClose }) {
  const userId = String(card?.userId || card?.ownerUserId || "").trim();
  const [style, setStyle] = useState(() =>
    card?.showcaseStyle && typeof card.showcaseStyle === "object"
      ? card.showcaseStyle
      : createDefaultShowcaseStyle()
  );
  const [loadingStyle, setLoadingStyle] = useState(() => !styleHasMedia(card?.showcaseStyle));
  const [face, setFace] = useState("front");

  /* 카드에 스타일이 비어 있으면 userId 로 공개 API 재조회 (게스트 필수) */
  useEffect(() => {
    if (styleHasMedia(card?.showcaseStyle)) {
      setStyle(card.showcaseStyle);
      setLoadingStyle(false);
      return undefined;
    }
    if (!userId) {
      setLoadingStyle(false);
      return undefined;
    }
    let cancelled = false;
    setLoadingStyle(true);
    (async () => {
      try {
        const url = apiUrl(`/api/lettering/showcase/style/${encodeURIComponent(userId)}`);
        const res = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "omit",
          cache: "no-store"
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data?.live && typeof data.live === "object") {
          setStyle(data.live);
        }
      } catch {
        /* ignore — 아래 폴백 */
      } finally {
        if (!cancelled) setLoadingStyle(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, card?.showcaseStyle]);

  const previewCard = useMemo(
    () => ({
      ...card,
      showcaseStyle: style,
      userId: userId || card?.userId || "",
      ownerUserId: userId || card?.ownerUserId || card?.userId || ""
    }),
    [card, style, userId]
  );

  const hasMedia = styleHasMedia(style);
  const canClose = typeof onClose === "function";
  /* 공유 링크 — 유료 등록 명함은 송출 OFF와 무관하게 노출 */
  const includeDigitalCard = isPaidLetteringTier(card?.membershipTier)
    ? true
    : style?.includeDigitalCard !== false;

  if (loadingStyle) {
    return (
      <div className="flex h-full min-h-[50vh] items-center justify-center text-[14px] font-semibold text-slate-300">
        쇼케이스 불러오는 중…
      </div>
    );
  }

  if (hasMedia) {
    return (
      <div className="public-showcase-stage relative flex h-full min-h-0 flex-1 flex-col bg-[#0B101B]">
        <ShowcaseCallCarousel
          card={previewCard}
          verified
          incomingNumber={previewCard.phone || ""}
          membershipTier={previewCard.membershipTier || "paid"}
          isKnownContact
          scrollEnabled
          previewMode
          includeDigitalCard={includeDigitalCard}
          digitalCardOnly={false}
          preferContentSlide={false}
          socialOverlayEnabled
          showPeerClose={canClose}
          onPeerClose={canClose ? onClose : undefined}
          onKeypadToast={onToast}
          showcaseStyle={style}
          suppressBgm={false}
          face={face}
          onFaceChange={setFace}
        />
      </div>
    );
  }

  /* 사진·BGM 이 아직 없어도 공개 링크는 디지털 인증명함만이라도 노출 (송출 OFF면 안내) */
  if (!includeDigitalCard) {
    return (
      <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-2 px-6 text-center text-[14px] font-semibold text-slate-300">
        <p>쇼케이스 콘텐츠가 아직 없습니다.</p>
        {canClose ? (
          <button
            type="button"
            className="mt-2 rounded-full bg-white/10 px-4 py-2 text-[12px] font-bold text-white"
            onClick={onClose}
          >
            닫기
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="public-showcase-stage relative flex h-full min-h-0 flex-1 flex-col bg-[#0B101B] p-3">
      {canClose ? (
        <button
          type="button"
          className="showcase-call-carousel__slide-settings absolute right-3 top-3 z-20"
          aria-label="닫기"
          title="닫기"
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
          닫기
        </button>
      ) : null}
      <LetteringDigitalReception
        card={previewCard}
        verified
        incomingNumber={previewCard.phone || ""}
        face={face}
        onFaceChange={setFace}
        previewMode
      />
    </div>
  );
}
