import * as THREE from "three";
import { homeBlueprint } from "./homeBlueprint.js";
import { getVariant } from "./furnitureCatalog.js";
import {
  canvasToTexture,
  createFabricCanvas,
  createPolishedTileCanvas,
  createRugCanvas,
  createTvSampleCanvas,
  createWoodFloorCanvas
} from "./proceduralTextures.js";
import { resolveExterior, DEFAULT_EXTERIOR_REGION_CODE } from "./exteriors/registry.js";
import { createOwnerCharacter } from "./createOwnerCharacter.js";

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function roomShell(THREE, mats, minX, maxX, minZ, maxZ, H, opts = {}) {
  const g = new THREE.Group();
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mats.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  g.add(floor);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, d * 0.92), mats.ceiling);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(cx, H - 0.04, cz);
  g.add(ceil);

  // 우물천장 몰딩
  const mold = mats.trim;
  g.add(box(w * 0.94, 0.06, 0.06, mold, cx, H - 0.08, minZ + 0.08));
  g.add(box(w * 0.94, 0.06, 0.06, mold, cx, H - 0.08, maxZ - 0.08));
  g.add(box(0.06, 0.06, d * 0.94, mold, minX + 0.08, H - 0.08, cz));
  g.add(box(0.06, 0.06, d * 0.94, mold, maxX - 0.08, H - 0.08, cz));

  const t = 0.07;
  if (!opts.openNegZ) g.add(box(w + t, H, t, mats.wall, cx, H / 2, minZ - t / 2));
  if (!opts.openPosZ) g.add(box(w + t, H, t, mats.wall, cx, H / 2, maxZ + t / 2));
  if (!opts.openNegX) g.add(box(t, H, d, mats.wall, minX - t / 2, H / 2, cz));
  if (!opts.openPosX) g.add(box(t, H, d, mats.wall, maxX + t / 2, H / 2, cz));

  // 코브 간접광용 슬릿 메시 (emissive)
  if (opts.cove) {
    const cove = box(w * 0.7, 0.03, 0.08, mats.cove, cx, H - 0.12, cz);
    g.add(cove);
  }
  return g;
}

function buildFurnitureMesh(THREE, item, mats, textures) {
  const variant = getVariant(item.variantId) || { color: 0x888888, kind: item.kind };
  const g = new THREE.Group();
  g.name = item.id;
  g.userData = {
    furnitureId: item.id,
    kind: item.kind,
    variantId: item.variantId,
    replaceable: item.replaceable !== false,
    zone: item.zone
  };

  const col = variant.color;
  const mat = new THREE.MeshStandardMaterial({
    color: col,
    roughness: 0.7,
    metalness: 0.05,
    map: item.kind === "sofa" || item.kind === "bed" ? textures.fabric : null
  });

  if (item.kind === "sofa") {
    // 창을 향하는 라운지 소파 (+Z 정면)
    g.add(box(2.2, 0.34, 0.82, mat, 0, 0.2, 0));
    g.add(box(2.2, 0.4, 0.16, mat, 0, 0.5, -0.32));
    g.add(box(0.16, 0.38, 0.78, mat, -1.0, 0.38, 0));
    g.add(box(0.16, 0.38, 0.78, mat, 1.0, 0.38, 0));
    g.add(box(0.7, 0.1, 0.35, mat, -0.45, 0.42, 0.05));
    g.add(box(0.7, 0.1, 0.35, mat, 0.45, 0.42, 0.05));
  } else if (item.kind === "table") {
    const top = box(0.95, 0.04, 0.95, mats.marble || mats.wood, 0, 0.36, 0);
    g.add(top);
    g.add(box(0.14, 0.34, 0.14, mats.wood, 0, 0.17, 0));
  } else if (item.kind === "rug") {
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.85), mats.rug);
    rug.rotation.x = -Math.PI / 2;
    rug.position.y = 0.012;
    g.add(rug);
  } else if (item.kind === "floor_lamp") {
    g.add(box(0.26, 0.04, 0.26, mats.trim, 0, 0.02, 0));
    g.add(box(0.04, 1.5, 0.04, mats.trim, 0, 0.78, 0));
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.26, 12, 1, true),
      mats.lampShade
    );
    shade.position.y = 1.55;
    g.add(shade);
    const light = new THREE.PointLight(0xffd7a8, 0.55, 5, 2);
    light.position.y = 1.5;
    light.name = "lamp_light";
    g.add(light);
  } else if (item.kind === "pendant") {
    g.add(box(0.32, 0.08, 0.32, mats.lampShade, 0, 0, 0));
    const light = new THREE.PointLight(0xfff2df, 0.5, 5, 2);
    light.position.y = -0.12;
    light.name = "pendant_light";
    g.add(light);
  } else if (item.kind === "ceiling_tv") {
    // 수납형: 천장에 얇게 밀착 (창 시야를 가리지 않음). 필요 시 하강 확장 여지.
    const stowed = item.meta?.stowed !== false;
    const mount = new THREE.Group();
    mount.add(box(1.7, 0.06, 0.55, mats.trim, 0, 0, 0));
    if (stowed) {
      const panel = box(1.55, 0.08, 0.9, mats.tvBezel, 0, -0.05, 0.05);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.78), mats.tvScreen);
      screen.rotation.x = -Math.PI / 2;
      screen.position.set(0, -0.1, 0.05);
      mount.add(panel, screen);
    } else {
      mount.add(box(0.06, 0.35, 0.06, mats.tvBezel, 0, -0.2, 0));
      const panel = box(1.55, 0.88, 0.04, mats.tvBezel, 0, -0.7, 0);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.78), mats.tvScreen);
      screen.position.set(0, -0.7, 0.025);
      mount.add(panel, screen);
    }
    g.add(mount);
  } else if (item.kind === "plant") {
    g.add(box(0.28, 0.22, 0.28, mats.wood, 0, 0.11, 0));
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mat);
    leaf.position.y = 0.7;
    leaf.scale.set(1, 1.3, 1);
    g.add(leaf);
  } else if (item.kind === "bed") {
    g.add(box(2.1, 0.28, 1.5, mats.wood, 0, 0.2, 0));
    g.add(box(2.0, 0.22, 1.4, mat, 0, 0.42, 0));
    g.add(box(2.1, 0.55, 0.12, mats.wood, 0, 0.55, -0.7));
  } else if (item.kind === "side_table") {
    g.add(box(0.45, 0.45, 0.45, mats.wood, 0, 0.22, 0));
  } else if (item.kind === "dining_table") {
    g.add(box(1.4, 0.06, 0.8, mats.wood, 0, 0.72, 0));
    for (const [dx, dz] of [
      [-0.55, -0.28],
      [0.55, -0.28],
      [-0.55, 0.28],
      [0.55, 0.28]
    ]) {
      g.add(box(0.06, 0.7, 0.06, mats.wood, dx, 0.35, dz));
    }
  } else if (item.kind === "kitchen_counter") {
    g.add(box(2.2, 0.9, 0.6, mat, 0, 0.45, 0));
    g.add(box(2.2, 0.04, 0.62, mats.tile, 0, 0.92, 0));
  } else if (item.kind === "cabinet") {
    g.add(box(1.2, 1.8, 0.45, mat, 0, 0.9, 0));
  } else if (item.kind === "vanity") {
    g.add(box(1.05, 0.72, 0.48, mats.tile, 0, 0.36, 0));
    g.add(box(0.65, 0.72, 0.02, mats.mirror, 0, 1.32, -0.18));
  } else {
    g.add(box(0.5, 0.5, 0.5, mat, 0, 0.25, 0));
  }

  g.position.set(...item.position);
  if (item.rotationY) g.rotation.y = item.rotationY;
  return g;
}

/**
 * @param {{ exteriorRegionCode?: string, characterJson?: object|null, furnitureOverrides?: Record<string,string> }} opts
 */
export function createSpaceHomeScene(opts = {}) {
  const bp = homeBlueprint;
  const H = bp.height;
  const disposables = [];
  const track = (x) => {
    disposables.push(x);
    return x;
  };

  const woodMap = track(canvasToTexture(THREE, createWoodFloorCanvas(), { repeat: [4, 4] }));
  const tileMap = track(canvasToTexture(THREE, createPolishedTileCanvas(), { repeat: [3, 3] }));
  const fabricMap = track(canvasToTexture(THREE, createFabricCanvas("#8a9098"), { repeat: [2, 2] }));
  const rugMap = track(canvasToTexture(THREE, createRugCanvas(), { repeat: [1, 1] }));
  const tvMap = track(canvasToTexture(THREE, createTvSampleCanvas()));

  const mats = {
    floor: track(
      new THREE.MeshStandardMaterial({
        map: woodMap,
        roughness: 0.42,
        metalness: 0.06,
        color: 0xf5efe6
      })
    ),
    tile: track(
      new THREE.MeshStandardMaterial({
        map: tileMap,
        roughness: 0.26,
        metalness: 0.1,
        color: 0xf2f0ec
      })
    ),
    wall: track(new THREE.MeshStandardMaterial({ color: 0xece6dc, roughness: 0.9 })),
    ceiling: track(new THREE.MeshStandardMaterial({ color: 0xf8f5ef, roughness: 0.95 })),
    trim: track(new THREE.MeshStandardMaterial({ color: 0xd8d0c4, roughness: 0.65, metalness: 0.08 })),
    wood: track(new THREE.MeshStandardMaterial({ color: 0x9a7a55, roughness: 0.52, metalness: 0.05 })),
    marble: track(new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.28, metalness: 0.12 })),
    rug: track(new THREE.MeshStandardMaterial({ map: rugMap, roughness: 0.92, color: 0xe8dcc8 })),
    fabric: fabricMap,
    lampShade: track(
      new THREE.MeshStandardMaterial({
        color: 0xf0e6d4,
        roughness: 0.65,
        emissive: 0xffe0b0,
        emissiveIntensity: 0.25,
        side: THREE.DoubleSide
      })
    ),
    cove: track(
      new THREE.MeshStandardMaterial({
        color: 0xfff5e8,
        emissive: 0xffe2b8,
        emissiveIntensity: 0.55,
        roughness: 0.8
      })
    ),
    tvBezel: track(new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.4, metalness: 0.4 })),
    tvScreen: track(
      new THREE.MeshStandardMaterial({
        map: tvMap,
        roughness: 0.35,
        metalness: 0.2,
        emissive: 0x224466,
        emissiveIntensity: 0.35
      })
    ),
    glass: track(
      new THREE.MeshStandardMaterial({
        color: 0xb8d0e4,
        transparent: true,
        opacity: 0.08,
        roughness: 0.05,
        metalness: 0.04,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    ),
    mirror: track(
      new THREE.MeshStandardMaterial({ color: 0xb8c4d0, metalness: 0.85, roughness: 0.12 })
    ),
    locked: track(
      new THREE.MeshStandardMaterial({
        color: 0x667788,
        transparent: true,
        opacity: 0.22,
        depthWrite: false
      })
    )
  };

  const root = new THREE.Group();
  root.name = bp.id;

  // —— 4구역 셸 ——
  // 거실: +Z 통창을 위해 openPosZ (벽 제거가 핵심)
  root.add(
    roomShell(THREE, { ...mats, floor: mats.floor }, -2.7, 2.7, -2.0, 2.4, H, {
      openNegZ: true,
      openNegX: true,
      openPosZ: true,
      cove: true
    })
  );
  root.add(
    roomShell(THREE, { ...mats, floor: mats.floor }, -5.75, -2.95, -1.85, 2.1, H, {
      openPosX: true,
      openNegZ: true,
      cove: true
    })
  );
  root.add(
    roomShell(THREE, { ...mats, floor: mats.tile }, -2.5, 2.5, -5.0, -2.15, H, {
      openPosZ: true,
      openNegX: true,
      cove: true
    })
  );
  root.add(
    roomShell(THREE, { ...mats, floor: mats.tile }, -5.75, -2.95, -5.0, -2.15, H, {
      openPosX: true,
      openPosZ: true,
      cove: true
    })
  );

  // 대형 통창 (+Z) — 슬림 프레임만, 창문 앞 가구/벽 없음
  const glassW = 5.2;
  const glassH = H - 0.1;
  const glassZ = 2.4;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassW, glassH), mats.glass);
  glass.position.set(0, glassH / 2 + 0.02, glassZ);
  root.add(glass);
  // 슬림 프레임 + 세로 멀리언 2개
  root.add(box(5.35, 0.05, 0.06, mats.trim, 0, 0.03, glassZ));
  root.add(box(5.35, 0.05, 0.06, mats.trim, 0, H - 0.03, glassZ));
  root.add(box(0.05, glassH, 0.06, mats.trim, -2.6, H / 2, glassZ));
  root.add(box(0.05, glassH, 0.06, mats.trim, 2.6, H / 2, glassZ));
  root.add(box(0.04, glassH, 0.05, mats.trim, -0.85, H / 2, glassZ));
  root.add(box(0.04, glassH, 0.05, mats.trim, 0.85, H / 2, glassZ));

  // 욕실 샤워 파티션 (고정 구조물 — 교체 가구 아님)
  const showerGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 2.0),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xdde8f0,
        transparent: true,
        opacity: 0.22,
        roughness: 0.1,
        metalness: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    )
  );
  showerGlass.position.set(-3.55, 1.05, -4.35);
  showerGlass.rotation.y = Math.PI / 2;
  root.add(showerGlass);
  root.add(box(0.04, 2.0, 0.04, mats.trim, -3.55, 1.05, -3.75));
  root.add(box(0.9, 0.04, 0.9, mats.tile, -4.85, 0.02, -3.55));

  // 확장 슬롯 고스트 (은은하게)
  for (const slot of bp.expansionSlots) {
    const { minX, maxX, minZ, maxZ } = slot.bounds;
    const ghost = box(maxX - minX, H * 0.9, maxZ - minZ, mats.locked, (minX + maxX) / 2, H / 2, (minZ + maxZ) / 2);
    ghost.userData.expansionSlot = slot.id;
    root.add(ghost);
  }

  // 가구
  const furnitureRoot = new THREE.Group();
  furnitureRoot.name = "furniture_root";
  const furnitureMap = new Map();
  const overrides = opts.furnitureOverrides || {};
  for (const item of bp.furniture) {
    const placed = {
      ...item,
      variantId: overrides[item.id] || item.variantId
    };
    const mesh = buildFurnitureMesh(THREE, placed, mats, { fabric: fabricMap });
    furnitureRoot.add(mesh);
    furnitureMap.set(item.id, mesh);
  }
  root.add(furnitureRoot);

  // 조명 리그 (프리셋에서 강도 조절)
  const lights = {
    ambient: new THREE.AmbientLight(0xfff4e8, 0.32),
    hemi: new THREE.HemisphereLight(0xffe8d0, 0x3a3028, 0.28),
    sun: new THREE.DirectionalLight(0xffe0c0, 0.55),
    coveBoost: new THREE.PointLight(0xffd9a8, 0.35, 12, 2)
  };
  lights.sun.position.set(-3, 6, 4);
  lights.coveBoost.position.set(0, H - 0.2, 0);
  Object.values(lights).forEach((l) => root.add(l));

  // Exterior
  const exteriorDef = resolveExterior(opts.exteriorRegionCode || DEFAULT_EXTERIOR_REGION_CODE);
  const windowCenter = new THREE.Vector3(0, H * 0.5, glassZ + 0.05);
  const exterior = exteriorDef.build(THREE, { windowCenter, roomHeight: H });
  root.add(exterior.root);

  // 캐릭터 — 모델 도입 전 스케일 프록시 (창을 바라봄)
  const character = createOwnerCharacter(opts.characterJson);
  const spawn = bp.character.spawn;
  character.setPosition(spawn[0], spawn[1], spawn[2]);
  character.setYaw(0);
  root.add(character.root);

  const worldBounds = {
    minX: -5.6,
    maxX: 2.55,
    minY: 0.9,
    maxY: H - 0.35,
    minZ: -4.85,
    maxZ: 2.15
  };

  return {
    root,
    blueprint: bp,
    zones: bp.zones,
    expansionSlots: bp.expansionSlots,
    furnitureMap,
    furnitureRoot,
    mats,
    lights,
    character,
    exterior: {
      regionCode: exteriorDef.regionCode,
      id: exteriorDef.id,
      labelKo: exteriorDef.labelKo,
      api: exterior
    },
    cameraDefaults: {
      ...bp.camera,
      position: bp.zones.living.camera.position,
      target: bp.zones.living.camera.target
    },
    bounds: worldBounds,
    replaceFurniture(furnitureId, variantId) {
      const old = furnitureMap.get(furnitureId);
      if (!old || !old.userData.replaceable) return false;
      const base = bp.furniture.find((f) => f.id === furnitureId);
      if (!base) return false;
      const next = buildFurnitureMesh(
        THREE,
        { ...base, variantId },
        mats,
        { fabric: fabricMap }
      );
      furnitureRoot.remove(old);
      old.traverse((o) => {
        o.geometry?.dispose?.();
      });
      furnitureRoot.add(next);
      furnitureMap.set(furnitureId, next);
      return true;
    },
    listReplaceableFurniture() {
      return bp.furniture
        .filter((f) => f.replaceable)
        .map((f) => {
          const live = furnitureMap.get(f.id);
          return {
            id: f.id,
            kind: f.kind,
            zone: f.zone,
            variantId: live?.userData.variantId || f.variantId,
            labelKo: getVariant(live?.userData.variantId || f.variantId)?.labelKo || f.id
          };
        });
    },
    dispose() {
      character.dispose();
      exterior.dispose();
      root.traverse((obj) => {
        obj.geometry?.dispose?.();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.());
          else obj.material.dispose?.();
        }
      });
      disposables.forEach((d) => d.dispose?.());
      root.clear();
    }
  };
}

/** 하위 호환 */
export function createLivingRoomScene(opts) {
  return createSpaceHomeScene(opts);
}
