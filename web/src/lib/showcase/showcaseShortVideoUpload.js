import { uploadVideoDirectToCdn, fetchVideoUploadStatus } from "../directVideoUpload.js";
import { compressAndUploadMediaImageOrThrow } from "../mediaImageUpload.js";

export const SHOWCASE_SHORT_VIDEO_MAX_IMAGES = 5;
export const SHOWCASE_SHORT_VIDEO_SLOT_INDEX = 5; // 0-based, 6th slot

export const SHOWCASE_SHORT_VIDEO_MAX_SECONDS = 30;
export const SHOWCASE_SHORT_VIDEO_MIN_SECONDS = 1;
export const SHOWCASE_SHORT_VIDEO_MAX_BYTES = 80 * 1024 * 1024; // 80MB
export const SHOWCASE_SHORT_VIDEO_ALLOWED_MIME = new Set(["video/mp4"]);

function ensureFile(file) {
  if (!file) throw new Error("영상 파일을 선택해 주세요.");
  if (!(file instanceof File)) return file;
  return file;
}

export function validateShowcaseShortVideoFile(file) {
  const f = ensureFile(file);
  const type = String(f.type || "").toLowerCase();
  const name = String(f.name || "").toLowerCase();
  const extOk = /\.mp4$/i.test(name);
  if (!SHOWCASE_SHORT_VIDEO_ALLOWED_MIME.has(type) && !extOk) {
    throw new Error("숏폼 영상은 mp4 형식만 업로드할 수 있습니다.");
  }
  if (Number(f.size) > SHOWCASE_SHORT_VIDEO_MAX_BYTES) {
    throw new Error(`숏폼 영상 용량은 ${Math.round(SHOWCASE_SHORT_VIDEO_MAX_BYTES / (1024 * 1024))}MB 이하만 업로드할 수 있습니다.`);
  }
  return f;
}

function sniffHasAudio(videoEl) {
  try {
    // Best-effort only (browser-dependent)
    if (typeof videoEl.mozHasAudio === "boolean") return videoEl.mozHasAudio;
    if (typeof videoEl.webkitAudioDecodedByteCount === "number") return videoEl.webkitAudioDecodedByteCount > 0;
    if (videoEl.audioTracks && typeof videoEl.audioTracks.length === "number") return videoEl.audioTracks.length > 0;
  } catch {
    /* ignore */
  }
  return false;
}

export async function readVideoMetadata(file) {
  const f = validateShowcaseShortVideoFile(file);
  const url = URL.createObjectURL(f);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    await new Promise((resolve, reject) => {
      const done = () => resolve();
      const fail = () => reject(new Error("영상 정보를 읽지 못했습니다."));
      video.addEventListener("loadedmetadata", done, { once: true });
      video.addEventListener("error", fail, { once: true });
    });
    const durationMs = Math.round(Math.max(0, Number(video.duration) || 0) * 1000);
    const width = Math.max(0, Number(video.videoWidth) || 0);
    const height = Math.max(0, Number(video.videoHeight) || 0);
    const hasAudio = sniffHasAudio(video);
    return { durationMs, width, height, hasAudio };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractFirstFrameThumbnailFile(file, opts = {}) {
  const f = validateShowcaseShortVideoFile(file);
  const maxWidth = Math.max(240, Number(opts.maxWidth) || 720);
  const maxHeight = Math.max(240, Number(opts.maxHeight) || 720);
  const seekSec = Math.max(0, Number(opts.seekSec) || 0.05);
  const quality = Math.max(0.5, Math.min(0.92, Number(opts.quality) || 0.86));

  const url = URL.createObjectURL(f);
  try {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise((resolve, reject) => {
      const done = () => resolve();
      const fail = () => reject(new Error("썸네일 생성을 위해 영상을 불러오지 못했습니다."));
      video.addEventListener("loadeddata", done, { once: true });
      video.addEventListener("error", fail, { once: true });
    });

    // Seek near the beginning (avoid black frames at 0.0 on some encoders)
    try {
      video.currentTime = Math.min(seekSec, Math.max(0, (Number(video.duration) || 0) - 0.01));
      await new Promise((resolve) => {
        video.addEventListener("seeked", resolve, { once: true });
      });
    } catch {
      /* ignore seek failure; capture current frame */
    }

    const srcW = Math.max(1, video.videoWidth || 1);
    const srcH = Math.max(1, video.videoHeight || 1);
    const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("썸네일 캔버스를 생성하지 못했습니다.");
    ctx.drawImage(video, 0, 0, w, h);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("썸네일 이미지 생성에 실패했습니다."))),
        "image/jpeg",
        quality
      );
    });

    const base = String(f.name || "short-video").replace(/\.[a-z0-9]+$/i, "");
    return new File([blob], `${base}_thumb.jpg`, { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Showcase 숏폼 업로드 (비디오 바이트는 R2 직행 PUT, 썸네일은 이미지 업로드 파이프라인 재사용)
 * @returns {Promise<{ videoUrl: string, thumbnailUrl: string, hasAudio: boolean, durationMs: number, width: number, height: number, sizeBytes: number, mime: string }>}
 */
export async function uploadShowcaseShortVideoOrThrow(file, opts = {}) {
  const f = validateShowcaseShortVideoFile(file);

  const status = await fetchVideoUploadStatus().catch(() => ({ configured: false }));
  if (!status.configured) {
    throw new Error("영상 업로드가 아직 설정되지 않았습니다. 관리자에게 문의해 주세요.");
  }

  const meta = await readVideoMetadata(f);
  const durationSec = meta.durationMs / 1000;
  if (durationSec < SHOWCASE_SHORT_VIDEO_MIN_SECONDS) {
    throw new Error("영상 길이가 너무 짧습니다.");
  }
  if (durationSec > SHOWCASE_SHORT_VIDEO_MAX_SECONDS) {
    throw new Error(`숏폼 영상은 ${SHOWCASE_SHORT_VIDEO_MAX_SECONDS}초 이하만 업로드할 수 있습니다.`);
  }

  // 1) upload video (direct PUT)
  const videoUrl = await uploadVideoDirectToCdn(f, opts.onProgress);

  // 2) upload thumbnail (image pipeline -> R2)
  let thumbnailUrl = "";
  try {
    const thumbFile = await extractFirstFrameThumbnailFile(f, opts.thumbnail);
    const thumb = await compressAndUploadMediaImageOrThrow(thumbFile, "showcase", {
      allowDataUrlFallback: false
    });
    thumbnailUrl = String(thumb.url || "").trim();
  } catch (e) {
    // Safe fallback: allow viewer to render video poster-less.
    console.warn("[showcase-short-video] thumbnail extract/upload failed", e);
  }

  return {
    videoUrl,
    thumbnailUrl,
    hasAudio: meta.hasAudio === true,
    durationMs: meta.durationMs,
    width: meta.width,
    height: meta.height,
    sizeBytes: Number(f.size) || 0,
    mime: String(f.type || "video/mp4").toLowerCase() || "video/mp4"
  };
}

