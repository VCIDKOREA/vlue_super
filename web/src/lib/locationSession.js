const KEY = "vlue_location_session_v1";
const THEME_KEY = "vlue_map_theme_v1";

const listeners = new Set();

function readTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark" || value === "auto") return value;
  } catch {
    /* ignore */
  }
  return "auto";
}

function blank() {
  return {
    open: false,
    minimized: false,
    mode: "family",
    roomId: "",
    departed: false,
    theme: readTheme(),
    flyTo: null
  };
}

function load() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return blank();
    return { ...blank(), ...JSON.parse(raw), theme: readTheme(), open: false };
  } catch {
    return blank();
  }
}

let state = load();

function emit() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...state, flyTo: null }));
    localStorage.setItem(THEME_KEY, state.theme || "auto");
  } catch {
    /* ignore */
  }
  listeners.forEach((fn) => fn(state));
}

export function getLocationSession() {
  return state;
}

export function subscribeLocationSession(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function openLocation(_mode = "family") {
  state = {
    ...state,
    open: true,
    minimized: false,
    mode: "family",
    roomId: "",
    departed: false
  };
  emit();
}

/** 가족위치는 바로 종료 (V-Map 미니맵 유지 없음). */
export function dismissLocation() {
  state = { ...state, open: false, minimized: false, mode: "family", roomId: "", departed: false };
  emit();
}

export function restoreLocation() {
  state = { ...state, open: true, minimized: false };
  emit();
}

export function exitVmapRoom() {
  state = { ...state, open: false, minimized: false, mode: "family", roomId: "", departed: false, flyTo: null };
  emit();
}

export function patchLocationSession(partial) {
  const next = { ...state, ...partial };
  /* V-MAP 단일화: mode는 항상 family */
  if (next.mode === "vmap") next.mode = "family";
  state = next;
  emit();
}

export function setMapThemePreference(theme) {
  state = { ...state, theme: theme === "light" || theme === "dark" ? theme : "auto" };
  emit();
}
