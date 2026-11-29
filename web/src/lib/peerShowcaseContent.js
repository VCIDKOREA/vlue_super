import { peerAuthCycleLapsed } from "./letteringMembership.js";

/**
 * 통화·공유에서 상대가 DCC/쇼케이스 송출 콘텐츠가 있는지.
 * 네이티브 VlueAuthMemberPopupPolicy 와 동일:
 * 명시 includeDigitalCard:false 만 인증 팝업.
 * 쇼케이스 미디어 또는 DCC 상호/로고가 있을 때만 풀 쇼케이스.
 */

/** 라이브 송출이 명시적으로 ON (includeDigitalCard === true) */
export function peerShowcaseBroadcastOn(style) {
  return Boolean(style && typeof style === "object" && style.includeDigitalCard === true);
}

export function peerShowcaseBroadcastOff(style) {
  return Boolean(style && typeof style === "object" && style.includeDigitalCard === false);
}

/**
 * 풀 쇼케이스/바 허용 여부 — 네이티브 hasBroadcastShowcaseContent 와 동일 게이트.
 * 명시 false 만 차단. 키 누락은 콘텐츠가 있으면 ON.
 */
export function peerMayOpenShowcase(card, style) {
  return peerHasDccOrShowcaseContent(card, style);
}

export function styleHasShowcaseMedia(style) {
  if (!style || typeof style !== "object") return false;
  if (Array.isArray(style.pages) && style.pages.some((p) => p && typeof p === "object")) {
    const meaningful = style.pages.some((p) => {
      if (!p || typeof p !== "object") return false;
      return Boolean(
        p.imageUrl ||
          p.mediaUrl ||
          p.photoUrl ||
          p.videoUrl ||
          (p.type && p.type !== "empty") ||
          (Array.isArray(p.blocks) && p.blocks.length)
      );
    });
    if (meaningful) return true;
  }
  if (Array.isArray(style.gallery?.photos) && style.gallery.photos.length > 0) return true;
  if (
    style.gallery &&
    typeof style.gallery === "object" &&
    style.gallery.shortVideo &&
    typeof style.gallery.shortVideo === "object" &&
    !Array.isArray(style.gallery.shortVideo) &&
    String(style.gallery.shortVideo.videoUrl || "").trim()
  ) {
    return true;
  }
  const bgm = style.bgm;
  if (bgm && typeof bgm === "object") {
    if (String(bgm.audioUrl || "").trim()) return true;
    if (Array.isArray(bgm.playlist) && bgm.playlist.some((t) => t && String(t.audioUrl || t.url || "").trim())) {
      return true;
    }
  }
  return false;
}

export function cardHasDccBody(card) {
  if (!card || typeof card !== "object") return false;
  return Boolean(
    String(card.organization || card.companyName || "").trim() ||
      String(card.titlePhotoUrl || "").trim() ||
      String(card.logoUrl || card.logo_url || "").trim() ||
      String(card.website || "").trim() ||
      String(card.title || card.jobTitle || "").trim()
  );
}

/** 송출 ON 일 때만 쓰는 약한 힌트(이메일·프로필사진) */
export function cardHasSoftIdentityHints(card) {
  if (!card || typeof card !== "object") return false;
  return Boolean(
    String(card.email || "").trim() ||
      String(card.photoUrl || card.image_url || card.avatarUrl || "").trim()
  );
}

/**
 * true = 풀 쇼케이스 허용.
 * 명시 includeDigitalCard:false → false.
 * 그 외(송출 ON · 키 누락) → 미디어·상호·DCC 실체·핸들이면 쇼케이스.
 */
/**
 * 등록된 쇼케이스 본문. 라이트 조회 스텁 `{type:"image"}` 와 DCC 명함 필드는 제외.
 */
export function styleHasRegisteredShowcase(style) {
  if (!style || typeof style !== "object") return false;
  if (Array.isArray(style.pages)) {
    for (const page of style.pages) {
      if (!page || typeof page !== "object") continue;
      if (
        page.imageUrl ||
        page.mediaUrl ||
        page.photoUrl ||
        page.videoUrl ||
        (Array.isArray(page.blocks) && page.blocks.length) ||
        (Array.isArray(page.gallery?.photos) && page.gallery.photos.length)
      ) {
        return true;
      }
    }
  }
  if (Array.isArray(style.gallery?.photos) && style.gallery.photos.some((photo) => photo?.url)) {
    return true;
  }
  if (
    style.gallery &&
    typeof style.gallery === "object" &&
    style.gallery.shortVideo &&
    typeof style.gallery.shortVideo === "object" &&
    !Array.isArray(style.gallery.shortVideo) &&
    String(style.gallery.shortVideo.videoUrl || "").trim()
  ) {
    return true;
  }
  return false;
}

export function peerHasDccOrShowcaseContent(card, style) {
  const st = style || card?.showcaseStyle || null;
  if (peerShowcaseBroadcastOff(st)) return false;
  /* 구독 만료 — DCC 명함·이메일·핸들만으로는 쇼케이스를 열지 않는다. */
  if (peerAuthCycleLapsed(card)) return styleHasRegisteredShowcase(st);
  const media = styleHasShowcaseMedia(st);
  const body = cardHasDccBody(card);
  /* 프로필 사진·이메일·핸들만으로 빈 쇼케이스를 열지 않음. 미디어 또는 DCC 상호/로고. */
  if (media || body) return true;
  return false;
}

/**
 * 접힌 빅푸시 바 크롬 (핸들 Showcase + 썸네일).
 * 페이지 본문 없어도 사진·핸들만 있으면 이름표시(인증-only) 대신 쇼케이스 바.
 */
export function peerHasShowcaseBarChrome(card, style) {
  const st = style || card?.showcaseStyle || null;
  if (st && typeof st === "object" && st.includeDigitalCard === false) return false;
  if (peerHasDccOrShowcaseContent(card, st)) return true;
  if (!peerShowcaseBroadcastOn(st) && card?.digitalCardActive !== true) {
    /* 송출 키·active 둘 다 없으면 바 크롬도 인증-only */
    const body = cardHasDccBody(card);
    if (!body) return false;
  }
  const handle = String(card?.publicHandle || card?.loginId || card?.vlueId || "")
    .trim()
    .replace(/^@/, "");
  const photo = String(
    card?.photoUrl || card?.image_url || card?.avatarUrl || card?.titlePhotoUrl || ""
  ).trim();
  return Boolean(handle || photo);
}
