import * as THREE from "three";
import { AVATAR_SLOTS, resolveAvatarLoadout } from "./avatarSlots.js";
import {
  canvasToMap,
  createFaceCanvas,
  createKnitCanvas,
  createPlaidCanvas,
  createShoeCanvas
} from "./avatarTextures.js";

function track(list, obj) {
  list.push(obj);
  return obj;
}

function matStd(list, opts) {
  return track(list, new THREE.MeshStandardMaterial(opts));
}

function mesh(geo, material, x, y, z) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/** 레이어드 롱 웨이브 헤어 — 단일 구체 덩어리 지양 */
function buildHair(THREE, mats, disposables) {
  const g = new THREE.Group();
  g.name = AVATAR_SLOTS.hair;

  const scalp = mesh(new THREE.SphereGeometry(0.125, 18, 14), mats.hair, 0, 0.02, -0.01);
  scalp.scale.set(1.05, 0.92, 1.08);
  g.add(scalp);

  // 앞머리 / 사이드 뱅
  const bangGeo = track(disposables, new THREE.SphereGeometry(0.07, 10, 8));
  for (const [x, y, z, sx, sy, sz, ry] of [
    [-0.06, 0.02, 0.1, 0.85, 0.55, 0.7, 0.2],
    [0.06, 0.02, 0.1, 0.85, 0.55, 0.7, -0.2],
    [0, 0.04, 0.11, 1.1, 0.45, 0.55, 0],
    [-0.1, -0.02, 0.06, 0.7, 0.9, 0.55, 0.4],
    [0.1, -0.02, 0.06, 0.7, 0.9, 0.55, -0.4]
  ]) {
    const b = mesh(bangGeo, mats.hairSoft, x, y, z);
    b.scale.set(sx, sy, sz);
    b.rotation.y = ry;
    g.add(b);
  }

  // 어깨·등까지 내려오는 웨이브 스트랜드
  const strandGeo = track(disposables, new THREE.CapsuleGeometry(0.045, 0.28, 4, 8));
  const strands = [
    [-0.14, -0.22, 0.02, 0.15, 1.15, 0.9, 0.35],
    [0.14, -0.22, 0.02, -0.15, 1.15, 0.9, -0.35],
    [-0.1, -0.32, -0.06, 0.25, 1.35, 1.0, 0.5],
    [0.1, -0.32, -0.06, -0.25, 1.35, 1.0, -0.5],
    [-0.05, -0.38, -0.1, 0.1, 1.45, 1.05, 0.2],
    [0.05, -0.38, -0.1, -0.1, 1.45, 1.05, -0.2],
    [0, -0.42, -0.12, 0, 1.5, 1.1, 0],
    [-0.16, -0.18, -0.04, 0.4, 1.05, 0.85, 0.7],
    [0.16, -0.18, -0.04, -0.4, 1.05, 0.85, -0.7]
  ];
  for (const [x, y, z, rx, sy, sz, ry] of strands) {
    const s = mesh(strandGeo, mats.hair, x, y, z);
    s.scale.set(0.85, sy, sz * 0.9);
    s.rotation.set(rx, ry, 0);
    g.add(s);
  }

  // 하이라이트 레이어 (약간 밝은 색)
  const hi = mesh(new THREE.SphereGeometry(0.11, 12, 10), mats.hairHi, 0.04, 0.06, 0.02);
  hi.scale.set(0.7, 0.5, 0.8);
  g.add(hi);

  return g;
}

function buildFaceFeatures(THREE, mats, disposables) {
  const g = new THREE.Group();
  g.name = AVATAR_SLOTS.face;

  // 코
  const nose = mesh(
    track(disposables, new THREE.SphereGeometry(0.018, 8, 6)),
    mats.skinSoft,
    0,
    -0.01,
    0.112
  );
  nose.scale.set(0.85, 1.1, 1.2);
  g.add(nose);

  // 입체 눈 (텍스처 + 메시로 세미 리얼 인상)
  const eyeWhiteGeo = track(disposables, new THREE.SphereGeometry(0.022, 10, 8));
  const irisGeo = track(disposables, new THREE.SphereGeometry(0.014, 10, 8));
  const pupilGeo = track(disposables, new THREE.SphereGeometry(0.007, 8, 6));
  const highlightGeo = track(disposables, new THREE.SphereGeometry(0.004, 6, 4));

  const placeEye = (sign) => {
    const eye = new THREE.Group();
    eye.position.set(sign * 0.042, 0.015, 0.1);
    const white = mesh(eyeWhiteGeo, mats.eyeWhite, 0, 0, 0);
    white.scale.set(1.15, 0.85, 0.7);
    const iris = mesh(irisGeo, mats.iris, 0, 0, 0.012);
    const pupil = mesh(pupilGeo, mats.pupil, 0, 0, 0.02);
    const hi = mesh(highlightGeo, mats.eyeHi, -0.005, 0.005, 0.024);
    eye.add(white, iris, pupil, hi);
    // 속눈썹 라인
    const lid = mesh(
      track(disposables, new THREE.TorusGeometry(0.024, 0.003, 4, 10, Math.PI)),
      mats.lash,
      0,
      0.008,
      0.01
    );
    lid.rotation.x = 1.2;
    lid.rotation.z = sign * 0.1;
    eye.add(lid);
    g.add(eye);
  };
  placeEye(-1);
  placeEye(1);

  // 입술
  const lip = mesh(
    track(disposables, new THREE.CapsuleGeometry(0.008, 0.028, 3, 6)),
    mats.lip,
    0,
    -0.045,
    0.108
  );
  lip.rotation.z = Math.PI / 2;
  lip.scale.set(1, 0.55, 0.7);
  g.add(lip);

  // 귀
  const earGeo = track(disposables, new THREE.SphereGeometry(0.028, 8, 6));
  const earL = mesh(earGeo, mats.skin, -0.118, 0, 0);
  earL.scale.set(0.55, 1, 0.7);
  const earR = mesh(earGeo, mats.skin, 0.118, 0, 0);
  earR.scale.set(0.55, 1, 0.7);
  g.add(earL, earR);

  return g;
}

function buildPleatedSkirt(THREE, mats, disposables) {
  const g = new THREE.Group();
  g.name = AVATAR_SLOTS.bottom;
  const waist = mesh(
    track(disposables, new THREE.CylinderGeometry(0.13, 0.14, 0.08, 16)),
    mats.plaid,
    0,
    0.04,
    0
  );
  g.add(waist);

  const pleatCount = 14;
  const pleatGeo = track(disposables, new THREE.BoxGeometry(0.055, 0.28, 0.04));
  for (let i = 0; i < pleatCount; i += 1) {
    const a = (i / pleatCount) * Math.PI * 2;
    const r = 0.145;
    const p = mesh(pleatGeo, mats.plaid, Math.sin(a) * r, -0.12, Math.cos(a) * r);
    p.rotation.y = a;
    p.rotation.x = 0.08;
    g.add(p);
  }
  // 안감 원뿔로 실루엣 보강
  const under = mesh(
    track(disposables, new THREE.CylinderGeometry(0.12, 0.2, 0.26, 16, 1, true)),
    mats.plaidDark,
    0,
    -0.12,
    0
  );
  g.add(under);
  return g;
}

function buildTop(THREE, mats, disposables, armAttach) {
  const g = new THREE.Group();
  g.name = AVATAR_SLOTS.top;

  const torso = mesh(
    track(disposables, new THREE.CapsuleGeometry(0.14, 0.32, 6, 12)),
    mats.knit,
    0,
    0,
    0
  );
  torso.scale.set(1.05, 1, 0.85);
  g.add(torso);

  // 오프숄더 칼라 (앞쪽 낮게)
  const collar = mesh(
    track(disposables, new THREE.TorusGeometry(0.11, 0.018, 6, 16, Math.PI * 1.2)),
    mats.knitSoft,
    0,
    0.2,
    0.04
  );
  collar.rotation.set(1.35, 0, 0);
  g.add(collar);

  // 리본
  const bow = mesh(track(disposables, new THREE.BoxGeometry(0.055, 0.028, 0.018)), mats.knitSoft, 0, 0.24, 0.12);
  g.add(bow);

  // 소매는 팔 본에 부착 (호출측)
  armAttach.sleeveGeo = track(disposables, new THREE.CapsuleGeometry(0.055, 0.22, 4, 8));
  armAttach.sleeveMat = mats.knit;

  return g;
}

function buildShoes(THREE, mats, disposables) {
  const makeFoot = (sign) => {
    const g = new THREE.Group();
    g.name = sign < 0 ? "shoe_L" : "shoe_R";
    const sock = mesh(
      track(disposables, new THREE.CylinderGeometry(0.042, 0.04, 0.12, 10)),
      mats.sock,
      0,
      0.08,
      0
    );
    const shoe = mesh(
      track(disposables, new THREE.BoxGeometry(0.09, 0.055, 0.16)),
      mats.shoe,
      0,
      0.028,
      0.02
    );
    const sole = mesh(
      track(disposables, new THREE.BoxGeometry(0.095, 0.025, 0.17)),
      mats.sole,
      0,
      0.005,
      0.02
    );
    g.add(sock, shoe, sole);
    return g;
  };
  return { left: makeFoot(-1), right: makeFoot(1) };
}

/**
 * 세미 리얼 SPACE HOME 소유자 아바타.
 * 실제 GLB 리그는 없으며, 계층 메시 + 절차 텍스처로 구현.
 */
export function buildSemiRealAvatar(characterJson = null) {
  const loadout = resolveAvatarLoadout(characterJson);
  const disposables = [];
  const geos = [];

  const faceMap = track(disposables, canvasToMap(THREE, createFaceCanvas(), { noRepeat: true }));
  const knitMap = track(disposables, canvasToMap(THREE, createKnitCanvas(), { repeat: [2, 3] }));
  const plaidMap = track(disposables, canvasToMap(THREE, createPlaidCanvas(), { repeat: [2, 2] }));
  const shoeMap = track(disposables, canvasToMap(THREE, createShoeCanvas(), { repeat: [1, 1] }));

  const mats = {
    skin: matStd(disposables, { color: 0xe8c4a8, roughness: 0.72, metalness: 0.02 }),
    skinSoft: matStd(disposables, { color: 0xefd0b8, roughness: 0.65, metalness: 0.02 }),
    face: matStd(disposables, {
      map: faceMap,
      roughness: 0.68,
      metalness: 0.02
    }),
    hair: matStd(disposables, { color: 0x4a3228, roughness: 0.55, metalness: 0.05 }),
    hairSoft: matStd(disposables, { color: 0x5c3f32, roughness: 0.6, metalness: 0.04 }),
    hairHi: matStd(disposables, {
      color: 0x7a5a44,
      roughness: 0.45,
      metalness: 0.08,
      transparent: true,
      opacity: 0.55
    }),
    knit: matStd(disposables, { map: knitMap, color: 0xf2ebe0, roughness: 0.85, metalness: 0 }),
    knitSoft: matStd(disposables, { color: 0xf7f0e6, roughness: 0.8, metalness: 0 }),
    plaid: matStd(disposables, { map: plaidMap, roughness: 0.78, metalness: 0 }),
    plaidDark: matStd(disposables, { color: 0x6a4e38, roughness: 0.82, side: THREE.DoubleSide }),
    sock: matStd(disposables, { color: 0xfafafa, roughness: 0.9 }),
    shoe: matStd(disposables, { map: shoeMap, color: 0xf0f0f0, roughness: 0.55, metalness: 0.1 }),
    sole: matStd(disposables, { color: 0xe0e0e0, roughness: 0.7 }),
    eyeWhite: matStd(disposables, { color: 0xf7f4ef, roughness: 0.35, metalness: 0.05 }),
    iris: matStd(disposables, { color: 0x4a2e22, roughness: 0.4, metalness: 0.1 }),
    pupil: matStd(disposables, { color: 0x0a0605, roughness: 0.3 }),
    eyeHi: matStd(disposables, { color: 0xffffff, roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.15 }),
    lash: matStd(disposables, { color: 0x1a100c, roughness: 0.8 }),
    lip: matStd(disposables, { color: 0xc4787a, roughness: 0.55, metalness: 0.05 })
  };

  const root = new THREE.Group();
  root.name = "owner_character_semi_real";
  root.userData.loadout = loadout;

  // —— 본 계층 ——
  const hips = new THREE.Group();
  hips.name = "bone_hips";
  hips.position.y = 0.92;
  root.add(hips);

  const spine = new THREE.Group();
  spine.name = "bone_spine";
  spine.position.y = 0.18;
  hips.add(spine);

  const slots = {
    body: new THREE.Group(),
    head: new THREE.Group(),
    face: new THREE.Group(),
    hair: new THREE.Group(),
    top: new THREE.Group(),
    bottom: new THREE.Group(),
    shoes: new THREE.Group(),
    accessories: new THREE.Group()
  };
  Object.entries(AVATAR_SLOTS).forEach(([key, name]) => {
    slots[key].name = name;
  });

  // Body (다리 피부 — 스커트 아래)
  slots.body.name = AVATAR_SLOTS.body;
  const thighGeo = track(geos, new THREE.CapsuleGeometry(0.055, 0.28, 4, 8));
  const calfGeo = track(geos, new THREE.CapsuleGeometry(0.045, 0.26, 4, 8));

  const legL = new THREE.Group();
  legL.name = "bone_leg_L";
  legL.position.set(-0.07, 0, 0);
  const thighL = mesh(thighGeo, mats.skin, 0, -0.2, 0);
  const shinL = new THREE.Group();
  shinL.name = "bone_shin_L";
  shinL.position.y = -0.38;
  const calfL = mesh(calfGeo, mats.skin, 0, -0.16, 0);
  shinL.add(calfL);
  legL.add(thighL, shinL);
  hips.add(legL);

  const legR = new THREE.Group();
  legR.name = "bone_leg_R";
  legR.position.set(0.07, 0, 0);
  const thighR = mesh(thighGeo, mats.skin, 0, -0.2, 0);
  const shinR = new THREE.Group();
  shinR.name = "bone_shin_R";
  shinR.position.y = -0.38;
  const calfR = mesh(calfGeo, mats.skin, 0, -0.16, 0);
  shinR.add(calfR);
  legR.add(thighR, shinR);
  hips.add(legR);

  // Shoes on shins
  const shoes = buildShoes(THREE, mats, geos);
  shoes.left.position.set(0, -0.32, 0.02);
  shoes.right.position.set(0, -0.32, 0.02);
  shinL.add(shoes.left);
  shinR.add(shoes.right);
  slots.shoes.add(new THREE.Group()); // 슬롯 마커
  root.add(slots.shoes);

  // Bottom (skirt on hips)
  const skirt = buildPleatedSkirt(THREE, mats, geos);
  skirt.position.y = -0.02;
  slots.bottom.add(skirt);
  hips.add(slots.bottom);

  // Top on spine
  const armAttach = {};
  const top = buildTop(THREE, mats, geos, armAttach);
  top.position.y = 0.12;
  slots.top.add(top);
  spine.add(slots.top);

  // Arms
  const upperArmGeo = track(geos, new THREE.CapsuleGeometry(0.042, 0.2, 4, 8));
  const foreArmGeo = track(geos, new THREE.CapsuleGeometry(0.035, 0.18, 4, 8));
  const handGeo = track(geos, new THREE.SphereGeometry(0.032, 8, 6));

  function makeArm(sign) {
    const arm = new THREE.Group();
    arm.name = sign < 0 ? "bone_arm_L" : "bone_arm_R";
    arm.position.set(sign * 0.18, 0.28, 0);
    const upper = mesh(upperArmGeo, mats.skin, 0, -0.12, 0);
    const sleeve = mesh(armAttach.sleeveGeo, armAttach.sleeveMat, 0, -0.08, 0);
    sleeve.scale.set(1.15, 0.95, 1.15);
    const elbow = new THREE.Group();
    elbow.name = sign < 0 ? "bone_elbow_L" : "bone_elbow_R";
    elbow.position.y = -0.26;
    const fore = mesh(foreArmGeo, mats.skin, 0, -0.1, 0);
    const hand = mesh(handGeo, mats.skinSoft, 0, -0.22, 0);
    elbow.add(fore, hand);
    arm.add(upper, sleeve, elbow);
    arm.rotation.z = sign * 0.12;
    return { arm, elbow };
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  spine.add(leftArm.arm, rightArm.arm);

  // Neck + Head
  const neck = new THREE.Group();
  neck.name = "bone_neck";
  neck.position.y = 0.38;
  spine.add(neck);

  const neckMesh = mesh(
    track(geos, new THREE.CylinderGeometry(0.045, 0.055, 0.08, 10)),
    mats.skin,
    0,
    0.02,
    0
  );
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = AVATAR_SLOTS.head;
  head.position.y = 0.14;
  const skull = mesh(track(geos, new THREE.SphereGeometry(0.125, 20, 16)), mats.face, 0, 0, 0);
  skull.scale.set(0.95, 1.05, 0.92);
  slots.head.add(skull);
  const face = buildFaceFeatures(THREE, mats, geos);
  slots.face.add(face);
  head.add(slots.head, slots.face);

  const hair = buildHair(THREE, mats, geos);
  hair.position.y = 0.04;
  slots.hair.add(hair);
  head.add(slots.hair);
  neck.add(head);

  // Accessories placeholder
  slots.accessories.visible = false;
  head.add(slots.accessories);

  // Body slot marker (hips volume under clothes — 얇은 골반)
  const pelvis = mesh(
    track(geos, new THREE.SphereGeometry(0.12, 12, 10)),
    mats.skin,
    0,
    -0.05,
    0
  );
  pelvis.scale.set(1.1, 0.7, 0.85);
  slots.body.add(pelvis);
  hips.add(slots.body);

  // —— Animation ——
  let walkPhase = 0;
  let moving = false;
  let idleT = Math.random() * 10;
  const baseY = 0;

  function setMoving(v) {
    moving = Boolean(v);
  }

  function update(dt) {
    idleT += dt;
    if (moving) {
      walkPhase += dt * 8.5;
      const swing = Math.sin(walkPhase) * 0.55;
      const swingB = Math.sin(walkPhase + Math.PI) * 0.55;
      legL.rotation.x = swing;
      legR.rotation.x = swingB;
      shinL.rotation.x = Math.max(0, -swing) * 0.35;
      shinR.rotation.x = Math.max(0, -swingB) * 0.35;
      leftArm.arm.rotation.x = -swing * 0.55;
      rightArm.arm.rotation.x = -swingB * 0.55;
      leftArm.elbow.rotation.x = -0.25 + Math.abs(swing) * 0.2;
      rightArm.elbow.rotation.x = -0.25 + Math.abs(swingB) * 0.2;
      spine.rotation.y = Math.sin(walkPhase) * 0.06;
      hips.rotation.y = Math.sin(walkPhase) * 0.04;
      root.position.y = baseY + Math.abs(Math.sin(walkPhase * 2)) * 0.025;
      // 헤어 살짝 흔들림
      slots.hair.rotation.z = Math.sin(walkPhase) * 0.03;
      slots.hair.rotation.x = Math.sin(walkPhase * 2) * 0.02;
    } else {
      walkPhase *= 0.88;
      legL.rotation.x *= 0.85;
      legR.rotation.x *= 0.85;
      shinL.rotation.x *= 0.85;
      shinR.rotation.x *= 0.85;
      leftArm.arm.rotation.x *= 0.85;
      rightArm.arm.rotation.x *= 0.85;
      leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, -0.15, 0.1);
      rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, -0.15, 0.1);
      spine.rotation.y *= 0.9;
      hips.rotation.y *= 0.9;
      // idle breathe
      const breathe = Math.sin(idleT * 1.6) * 0.012;
      spine.position.y = 0.18 + breathe;
      leftArm.arm.rotation.z = -0.12 + Math.sin(idleT * 1.2) * 0.02;
      rightArm.arm.rotation.z = 0.12 - Math.sin(idleT * 1.2) * 0.02;
      head.rotation.y = Math.sin(idleT * 0.5) * 0.04;
      root.position.y = THREE.MathUtils.lerp(root.position.y, baseY, 0.15);
      slots.hair.rotation.z *= 0.9;
      slots.hair.rotation.x *= 0.9;
    }
  }

  function setPosition(x, y, z) {
    root.position.set(x, y, z);
  }

  function setYaw(rad) {
    root.rotation.y = rad;
  }

  function dispose() {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    geos.forEach((g) => g.dispose?.());
    disposables.forEach((d) => d.dispose?.());
    root.clear();
  }

  /** 슬롯 그룹 참조 — 향후 교체 API용 */
  function getSlot(slotKey) {
    return slots[slotKey] || null;
  }

  return {
    root,
    height: 1.68,
    loadout,
    slots,
    getSlot,
    setPosition,
    setYaw,
    setMoving,
    update,
    dispose,
    style: "semi_real_procedural_v1",
    limitsNote:
      "GLB/스킨드 메시 없음. Three.js 절차적 메시+Canvas 텍스처. 콘셉트급 폴리싱은 후속 에셋 파이프라인 필요."
  };
}
