/**
 * 기본 외부 풍경: 황혼·야경 도심 (절차적).
 * setMood('day'|'dusk'|'night') 로 창밖 분위기 조절.
 */

/**
 * @param {typeof import('three')} THREE
 * @param {{ windowCenter: import('three').Vector3, roomHeight: number }} ctx
 */
export function buildKoreaCentralDuskExterior(THREE, ctx) {
  const root = new THREE.Group();
  root.name = "exterior_korea_central_dusk_v1";
  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  const windowLights = [];
  const buildingMats = [];

  const skyW = 56;
  const skyH = 26;
  const skyGeo = track(new THREE.PlaneGeometry(skyW, skyH, 1, 10));
  const pos = skyGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const paintSky = (mode) => {
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      const t = (y + skyH / 2) / skyH;
      let r;
      let g;
      let b;
      if (mode === "day") {
        r = 0.55 + 0.35 * t;
        g = 0.7 + 0.2 * t;
        b = 0.95;
      } else if (mode === "night") {
        r = 0.04 + 0.08 * t;
        g = 0.05 + 0.1 * t;
        b = 0.12 + 0.22 * t;
      } else {
        r = 0.95 * (1 - t) + 0.12 * t;
        g = 0.55 * (1 - t) + 0.18 * t;
        b = 0.28 * (1 - t) + 0.42 * t;
      }
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    skyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    skyGeo.attributes.color.needsUpdate = true;
  };
  paintSky("dusk");
  const skyMat = track(
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false })
  );
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.position.set(0, ctx.roomHeight * 0.55, ctx.windowCenter.z + 32);
  sky.frustumCulled = false;
  root.add(sky);

  const bandMat = track(
    new THREE.MeshBasicMaterial({ color: 0x4a3a48, transparent: true, opacity: 0.85, depthWrite: false })
  );
  const band = new THREE.Mesh(track(new THREE.PlaneGeometry(46, 3.4)), bandMat);
  band.position.set(0, 0.35, ctx.windowCenter.z + 20);
  root.add(band);

  const buildingMatFar = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a3344,
      roughness: 0.92,
      emissive: 0x2a1a10,
      emissiveIntensity: 0.22
    })
  );
  const buildingMatNear = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2634,
      roughness: 0.88,
      emissive: 0x4a3018,
      emissiveIntensity: 0.28
    })
  );
  buildingMats.push(buildingMatFar, buildingMatNear);

  // Instanced window lights (경량)
  const winGeo = track(new THREE.PlaneGeometry(0.22, 0.28));
  const winMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffc089,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    })
  );
  const maxWins = 220;
  const winMesh = new THREE.InstancedMesh(winGeo, winMat, maxWins);
  winMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  let winCount = 0;

  const addSkyline = (z, scale, mat, seed) => {
    let x = -16;
    let i = 0;
    while (x < 16) {
      const h = (1.1 + ((seed * (i + 3) * 17) % 41) / 9) * scale;
      const w = 0.5 + ((seed * (i + 5)) % 10) / 12;
      const geo = track(new THREE.BoxGeometry(w, h, 0.75));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x + w / 2, h / 2 - 0.05, z);
      root.add(mesh);

      const cols = 1 + (i % 3);
      const rows = 2 + (i % 4);
      for (let row = 0; row < rows && winCount < maxWins; row += 1) {
        for (let col = 0; col < cols && winCount < maxWins; col += 1) {
          if ((row + col + i) % 3 === 0) continue;
          dummy.position.set(
            x + 0.18 + col * (w / (cols + 1)),
            0.35 + row * (h / (rows + 1)),
            z + 0.4
          );
          dummy.updateMatrix();
          winMesh.setMatrixAt(winCount, dummy.matrix);
          winCount += 1;
        }
      }
      x += w + 0.22 + ((seed + i) % 4) * 0.07;
      i += 1;
    }
  };

  addSkyline(ctx.windowCenter.z + 14, 1.05, buildingMatFar, 11);
  addSkyline(ctx.windowCenter.z + 9.2, 1.4, buildingMatNear, 29);
  winMesh.count = winCount;
  winMesh.instanceMatrix.needsUpdate = true;
  root.add(winMesh);
  windowLights.push(winMat);

  // 강/도로 빛 띠
  const road = new THREE.Mesh(
    track(new THREE.PlaneGeometry(40, 0.35)),
    track(new THREE.MeshBasicMaterial({ color: 0xffaa66, transparent: true, opacity: 0.35 }))
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.02, ctx.windowCenter.z + 11);
  root.add(road);

  const sun = new THREE.DirectionalLight(0xffc9a0, 0.5);
  sun.position.set(-4, 8, ctx.windowCenter.z + 10);
  root.add(sun);
  const hemi = new THREE.HemisphereLight(0x9bb4d0, 0x2a2218, 0.3);
  root.add(hemi);

  const setMoodSafe = (mode) => {
    paintSky(mode);
    if (mode === "day") {
      winMat.opacity = 0.15;
      winMat.color.setHex(0xffe8c8);
      buildingMats.forEach((m) => {
        m.emissiveIntensity = 0.04;
      });
      sun.intensity = 0.75;
      bandMat.opacity = 0.35;
      road.material.opacity = 0.12;
    } else if (mode === "night") {
      winMat.opacity = 0.9;
      winMat.color.setHex(0xffc070);
      buildingMats.forEach((m) => {
        m.emissiveIntensity = 0.35;
      });
      sun.intensity = 0.12;
      bandMat.opacity = 0.55;
      road.material.opacity = 0.55;
    } else {
      winMat.opacity = 0.55;
      winMat.color.setHex(0xffc089);
      buildingMats.forEach((m) => {
        m.emissiveIntensity = 0.16;
      });
      sun.intensity = 0.5;
      bandMat.opacity = 0.85;
      road.material.opacity = 0.35;
    }
  };

  return {
    root,
    setMood: setMoodSafe,
    dispose() {
      root.traverse((obj) => {
        if (obj.isMesh) obj.geometry = null;
      });
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      root.clear();
    }
  };
}
