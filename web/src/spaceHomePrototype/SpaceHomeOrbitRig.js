import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as THREE from "three";

/**
 * PC·모바일 궤도 + 캐릭터 연동 이동.
 * WASD: 캐릭터 이동, 카메라는 뒤를 따라감.
 * 드래그: 궤도 회전 / 휠·핀치: 줌
 */
export function createSpaceHomeOrbitRig(camera, domElement, opts) {
  const {
    target = [0, 1.15, 0],
    minDistance = 0.45,
    maxDistance = 5.8,
    minPolarAngle = 0.28,
    maxPolarAngle = Math.PI * 0.62,
    zoomSpeed = 1.45,
    rotateSpeed = 0.62,
    moveSpeed = 1.7,
    bounds,
    character = null,
    getMoveEnabled = () => true
  } = opts;

  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  controls.rotateSpeed = rotateSpeed;
  controls.zoomSpeed = zoomSpeed;
  controls.minDistance = minDistance;
  controls.maxDistance = maxDistance;
  controls.minPolarAngle = minPolarAngle;
  controls.maxPolarAngle = maxPolarAngle;
  controls.target.set(target[0], target[1], target[2]);
  controls.update();

  domElement.style.touchAction = "none";

  const keys = new Set();
  const onKeyDown = (e) => {
    if (!getMoveEnabled()) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
      keys.add(k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e) => {
    keys.delete(e.key.toLowerCase());
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const camOffset = new THREE.Vector3();
  let followYaw = 0;

  function clampPos(v) {
    if (!bounds) return;
    v.x = THREE.MathUtils.clamp(v.x, bounds.minX, bounds.maxX);
    v.z = THREE.MathUtils.clamp(v.z, bounds.minZ, bounds.maxZ);
  }

  function clampCamera() {
    if (!bounds) return;
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, bounds.minX, bounds.maxX);
    camera.position.y = THREE.MathUtils.clamp(camera.position.y, bounds.minY, bounds.maxY);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, bounds.minZ, bounds.maxZ);
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, bounds.minX, bounds.maxX);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.6, bounds.maxY);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, bounds.minZ, bounds.maxZ);
  }

  function flyTo(position, target, durationMs = 700) {
    const startPos = camera.position.clone();
    const startTarget = controls.target.clone();
    const endPos = new THREE.Vector3(...position);
    const endTarget = new THREE.Vector3(...target);
    const t0 = performance.now();
    return new Promise((resolve) => {
      const step = () => {
        const u = Math.min(1, (performance.now() - t0) / durationMs);
        const e = 1 - (1 - u) * (1 - u);
        camera.position.lerpVectors(startPos, endPos, e);
        controls.target.lerpVectors(startTarget, endTarget, e);
        controls.update();
        if (u < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  function update(dt = 0.016) {
    let moving = false;
    if (keys.size && getMoveEnabled()) {
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 0) forward.normalize();
      right.crossVectors(forward, camera.up).normalize();
      tmp.set(0, 0, 0);
      if (keys.has("w") || keys.has("arrowup")) tmp.add(forward);
      if (keys.has("s") || keys.has("arrowdown")) tmp.sub(forward);
      if (keys.has("a") || keys.has("arrowleft")) tmp.sub(right);
      if (keys.has("d") || keys.has("arrowright")) tmp.add(right);
      if (tmp.lengthSq() > 0) {
        moving = true;
        tmp.normalize().multiplyScalar(moveSpeed * dt);
        if (character?.root) {
          character.root.position.add(tmp);
          clampPos(character.root.position);
          followYaw = Math.atan2(tmp.x, tmp.z);
          character.setYaw(followYaw);
          character.setMoving(true);
          // 전신이 보이도록 타깃은 가슴~허리, 카메라는 약간 위·뒤에서 추적
          const focus = character.root.position.clone();
          focus.y += 1.05;
          controls.target.lerp(focus, 0.22);
          camOffset.set(0, 1.35, 0).addScaledVector(forward, -2.65);
          camera.position.lerp(focus.clone().add(camOffset), 0.18);
        } else {
          camera.position.add(tmp);
          controls.target.add(tmp);
        }
      }
    }
    if (character && !moving) character.setMoving(false);

    controls.update();
    clampCamera();
  }

  function dispose() {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    controls.dispose();
  }

  return { controls, update, dispose, clampCamera, flyTo, keys };
}
