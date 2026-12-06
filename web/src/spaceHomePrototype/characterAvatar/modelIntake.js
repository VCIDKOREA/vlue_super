/**
 * SPACE HOME 소유자 캐릭터 — 실제 스킨드 모델 도입 상태.
 *
 * Phase 3-2B-1D 결정:
 * - 조립형(절차적 캡슐) 캐릭터를 "완성 캐릭터"로 인정하지 않음
 * - 콘셉트급 세미 리얼 GLB/VRM을 이번 작업에서 확보·적용하지 못함 → 적용 보류
 * - 저품질 CC0 미니/블록/쿼터니우스 스타일 캐릭터로 대체하지 않음
 *
 * Three.js 0.184 GLTFLoader(addons)로 GLB 로드는 가능. VRM은 @pixiv/three-vrm 등
 * 신규 패키지가 필요해 현재 격리 조건에서는 비권장.
 */

export const CHARACTER_MODEL_STATUS = Object.freeze({
  phase: "3-2B-1D",
  applied: false,
  reason:
    "콘셉트(세미 리얼) 품질·법인 상용 라이선스·스킨드 리그·의상/헤어 분리 가능 모델을 프로젝트에 확보하지 못함",
  loaderReady: "three/addons/loaders/GLTFLoader.js",
  preferredFormats: ["glb", "gltf"],
  deferredFormats: ["vrm"] // 신규 패키지 없이 정식 VRM 지원 어려움
});

/**
 * 후보 모델 (적용 아님 — 도입 검토용)
 * qualityFit: concept 대비 적합도 평가
 */
export const CHARACTER_MODEL_CANDIDATES = Object.freeze([
  {
    id: "ready_player_me",
    name: "Ready Player Me full-body GLB",
    format: "glb",
    license: "상용: Developer/Partner 등록 필요. 미등록 시 CC BY-NC-SA (비상용)",
    qualityFit: "세미 리얼에 가장 근접. 헤어/의상 커스텀 파이프라인 존재",
    blocker: "법인 상용을 위해 RPM 파트너 가입·약관 확인 필요. 에셋 미다운로드",
    threejs: "GLTFLoader 가능"
  },
  {
    id: "mixamo_character",
    name: "Adobe Mixamo character + animations",
    format: "fbx→glb",
    license: "로열티 프리 상용 가능(Adobe FAQ). 원본 FBX 단독 재배포 금지",
    qualityFit: "게임 캐릭터급 가능하나 콘셉트 의상/얼굴과 불일치. 변환 파이프라인 필요",
    blocker: "Adobe 계정·수동 다운로드·Blender/툴 변환. 저장소에 원본 재배포 주의",
    threejs: "GLB 변환 후 GLTFLoader + AnimationMixer"
  },
  {
    id: "vroid_hub_filtered",
    name: "VRoid Hub (corporate commercial = allow)",
    format: "vrm",
    license: "모델별 상이. 법인 상용·재배포·개조 허용 모델만 후보",
    qualityFit: "세미 리얼/애니풍 혼재. 콘셉트 매칭 모델을 라이선스 필터로 선별 필요",
    blocker: "VRM 로더 패키지(@pixiv/three-vrm) 신규 설치 필요 — 현재 격리 조건 위반",
    threejs: "패키지 허용 후 가능"
  },
  {
    id: "quaternius_cc0",
    name: "Quaternius Ultimate Animated Character Pack",
    format: "fbx",
    license: "CC0 상용 OK",
    qualityFit: "낮음 — 로우폴리/카툰. 콘셉트 세미 리얼과 불일치",
    blocker: "품질 기준 미달로 채택 거부 (무료≠적합)",
    threejs: "변환 후 가능하나 채택하지 않음"
  },
  {
    id: "codelove_mini_cc0",
    name: "Mini Characters (codelove) Female A/F",
    format: "glb",
    license: "CC0",
    qualityFit: "매우 낮음 — 미니/토이 스케일",
    blocker: "품질 기준 미달로 채택 거부",
    threejs: "즉시 로드 가능하나 채택하지 않음"
  },
  {
    id: "commission_custom",
    name: "커스텀 세미 리얼 아바타 (외주/내부 제작)",
    format: "glb",
    license: "계약에 따른 전용 라이선스",
    qualityFit: "콘셉트 일치 목표에 가장 적합",
    blocker: "예산·제작 일정·헤어/의상 모듈 리그 스펙 확정 필요",
    threejs: "GLTFLoader + 슬롯 메시 네이밍 규약"
  }
]);

/** 도입 시 최소 체크리스트 */
export const CHARACTER_INTAKE_CHECKLIST = Object.freeze([
  "세미 리얼 비율·얼굴·헤어가 콘셉트와 이질감 없는가",
  "스킨드 메시 + 휴머노이드 스켈레톤 + idle/walk 클립",
  "법인 상용·재배포(런타임 포함)·개조 가능 라이선스 문서화",
  "Three.js 0.184 GLTFLoader로 로컬 로드 (신규 npm 패키지 없이)",
  "헤어/상의/하의/신발 메시 분리 또는 교체 파이프라인 가능 여부",
  "모바일 WebGL에서 폴리곤·텍스처 예산 통과"
]);
