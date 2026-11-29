import { readStatusMessage } from "../vlueAppSettings.js";

export const MYCASE_INTRO_STORAGE_KEY = "vlue_mycase_intro_v1";
export const MYCASE_INTRO_CHANGED_EVENT = "vlue-mycase-intro-changed";

const MAX_LEN = 200;

function normalizeIntro(raw) {
  return String(raw || "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, MAX_LEN);
}

/**
 * 케이스함 소개글(링크 포함)은 앱 전역 설정(`vlue_app_settings_v1`)과 분리해서 저장한다.
 * - 계정 전환/로그아웃 시 충돌 위험을 줄이기 위함
 * - 레거시 호환: 전용 키가 비어있으면 app settings의 statusMessage를 읽어 1회 마이그레이션
 */
export function readMyCaseIntro() {
  let v = "";
  try {
    v = normalizeIntro(localStorage.getItem(MYCASE_INTRO_STORAGE_KEY));
  } catch {
    v = "";
  }
  if (v) return v;

  // legacy fallback + migrate
  const legacy = normalizeIntro(readStatusMessage());
  if (!legacy) return "";
  try {
    localStorage.setItem(MYCASE_INTRO_STORAGE_KEY, legacy);
    window.dispatchEvent(new CustomEvent(MYCASE_INTRO_CHANGED_EVENT, { detail: { value: legacy } }));
  } catch {
    /* ignore */
  }
  return legacy;
}

export function writeMyCaseIntro(next) {
  const normalized = normalizeIntro(next);
  try {
    if (!normalized) localStorage.removeItem(MYCASE_INTRO_STORAGE_KEY);
    else localStorage.setItem(MYCASE_INTRO_STORAGE_KEY, normalized);
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(MYCASE_INTRO_CHANGED_EVENT, { detail: { value: normalized } }));
  } catch {
    /* ignore */
  }
  return normalized;
}

