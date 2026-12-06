/**
 * 창밖 풍경 레지스트리 — 거실 청사진과 독립.
 * 지역 코드를 키로 교체 가능 (이번 단계: 기본 1종만 등록).
 */

import { buildKoreaCentralDuskExterior } from "./koreaCentralDusk.js";

/** @typedef {{ id: string, labelKo: string, regionCode: string, build: (THREE: typeof import('three'), ctx: object) => { root: import('three').Object3D, dispose: () => void } }} ExteriorDef */

/** @type {Record<string, ExteriorDef>} */
const EXTERIORS = {
  korea_central_v1: {
    id: "korea_central_dusk_v1",
    labelKo: "대한민국 중앙 · 황혼 도심",
    regionCode: "korea_central_v1",
    build: buildKoreaCentralDuskExterior
  }
};

export const DEFAULT_EXTERIOR_REGION_CODE = "korea_central_v1";

export function listExteriorRegions() {
  return Object.values(EXTERIORS).map(({ id, labelKo, regionCode }) => ({ id, labelKo, regionCode }));
}

export function resolveExterior(regionCode = DEFAULT_EXTERIOR_REGION_CODE) {
  return EXTERIORS[regionCode] || EXTERIORS[DEFAULT_EXTERIOR_REGION_CODE];
}

/**
 * 배경 방식 비교 메모 (구현 선택 근거):
 * 1) 유리에 평면 텍스처 부착 — 원근·시차 없음, 카메라 이동 시 어색함.
 * 2) 큐브/이퀴렉탱귤러 스카이맵 — 깊이감 좋으나 외부 에셋 필요.
 * 3) 창 너머 다층 실루엣 + 그라데이션 스카이(절차) — 에셋 없이 시차·깊이 확보.
 * 이번 프로토타입은 (3)을 채택. 향후 지역별 파노라마는 ExteriorDef.build만 교체.
 */
export const EXTERIOR_TECH_NOTES = {
  chosen: "layered_procedural_cityscape",
  alternatives: ["flat_window_texture", "equirect_skybox", "cube_skybox"]
};
