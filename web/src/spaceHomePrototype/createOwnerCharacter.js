import * as THREE from "three";
import { CHARACTER_MODEL_STATUS } from "./characterAvatar/modelIntake.js";

/**
 * 소유자 캐릭터 팩토리 (Phase 3-2B-1D).
 *
 * 조립형 세미 리얼 아바타는 더 이상 "완성 캐릭터"로 제공하지 않는다.
 * 스킨드 GLB 모델 확보 전까지는 이동·카메라 연동용 스케일 프록시만 둔다.
 * (장난감 인형으로 오인되지 않도록 최소 표현)
 */
export function createOwnerCharacter(_characterJson = null) {
  const disposables = [];
  const root = new THREE.Group();
  root.name = "owner_character_pending";
  root.userData.modelStatus = CHARACTER_MODEL_STATUS;
  root.userData.role = "scale_proxy";

  const mat = new THREE.MeshStandardMaterial({
    color: 0xb8b0a6,
    roughness: 0.85,
    metalness: 0.02,
    transparent: true,
    opacity: 0.55
  });
  disposables.push(mat);

  // 키 1.68m 기준의 최소 실루엣 (완성 캐릭터 아님)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.7, 4, 10), mat);
  torso.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mat);
  head.position.y = 1.58;
  root.add(torso, head);

  let moving = false;
  let phase = 0;

  return {
    root,
    height: 1.68,
    style: "model_pending_scale_proxy",
    modelStatus: CHARACTER_MODEL_STATUS,
    setPosition(x, y, z) {
      root.position.set(x, y, z);
    },
    setYaw(rad) {
      root.rotation.y = rad;
    },
    setMoving(v) {
      moving = Boolean(v);
    },
    update(dt) {
      if (moving) {
        phase += dt * 8;
        root.position.y = Math.abs(Math.sin(phase * 2)) * 0.015;
      } else {
        root.position.y *= 0.85;
      }
    },
    dispose() {
      root.traverse((o) => o.geometry?.dispose?.());
      disposables.forEach((d) => d.dispose());
      root.clear();
    }
  };
}
