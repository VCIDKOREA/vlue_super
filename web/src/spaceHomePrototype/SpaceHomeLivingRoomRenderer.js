import * as THREE from "three";
import { createSpaceHomeScene } from "./createSpaceHomeScene.js";
import { createSpaceHomeOrbitRig } from "./SpaceHomeOrbitRig.js";
import { listVariantsForKind } from "./furnitureCatalog.js";

const LIGHT_PRESETS = {
  day: { ambient: 0.48, hemi: 0.4, sun: 0.85, cove: 0.15, exposure: 1.15, exterior: "day" },
  dusk: { ambient: 0.32, hemi: 0.28, sun: 0.55, cove: 0.35, exposure: 1.05, exterior: "dusk" },
  night: { ambient: 0.16, hemi: 0.14, sun: 0.12, cove: 0.7, exposure: 0.92, exterior: "night" }
};

/**
 * Three.js SPACE HOME 렌더러 (React 비의존, DB/API 없음).
 */
export class SpaceHomeLivingRoomRenderer {
  /**
   * @param {HTMLElement} container
   * @param {{ exteriorRegionCode?: string, characterJson?: object|null, onStats?: Function, getInputEnabled?: () => boolean }} options
   */
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this._raf = 0;
    this._disposed = false;
    this._lightingMode = "dusk";
    this._zoneId = "living";
    this._furnitureOverrides = {};
    this._stats = {
      webgl2: false,
      firstFrameMs: null,
      frames: 0,
      fps: 0,
      fpsMin: 999,
      fpsSamples: [],
      interacting: false
    };
    this._lastTs = 0;
    this._fpsWindowStart = 0;
    this._fpsWindowFrames = 0;
    this._bootTs = performance.now();

    this.canvas = document.createElement("canvas");
    this.canvas.className = "shlab__canvas";
    this.canvas.setAttribute("aria-label", "SPACE HOME 3D");
    container.replaceChildren(this.canvas);

    this.scenePack = createSpaceHomeScene({
      exteriorRegionCode: options.exteriorRegionCode,
      characterJson: options.characterJson || null,
      furnitureOverrides: this._furnitureOverrides
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1018);
    this.scene.add(this.scenePack.root);

    const cam = this.scenePack.cameraDefaults;
    this.camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far);
    this.camera.position.set(...cam.position);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance"
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = false;
    this._stats.webgl2 = Boolean(this.renderer.capabilities?.isWebGL2);

    this.rig = createSpaceHomeOrbitRig(this.camera, this.canvas, {
      target: cam.target,
      minDistance: cam.minDistance,
      maxDistance: cam.maxDistance,
      minPolarAngle: cam.minPolarAngle,
      maxPolarAngle: cam.maxPolarAngle,
      zoomSpeed: cam.zoomSpeed,
      rotateSpeed: cam.rotateSpeed,
      moveSpeed: cam.moveSpeed,
      bounds: this.scenePack.bounds,
      character: this.scenePack.character,
      getMoveEnabled: () => (this.options.getInputEnabled ? this.options.getInputEnabled() : true)
    });

    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);
    this._onControlsStart = () => {
      this._stats.interacting = true;
    };
    this._onControlsEnd = () => {
      this._stats.interacting = false;
    };
    this.rig.controls.addEventListener("start", this._onControlsStart);
    this.rig.controls.addEventListener("end", this._onControlsEnd);

    this.setLightingMode("dusk");
    this.resize();
    this._loop = this._loop.bind(this);
    this._raf = requestAnimationFrame(this._loop);
  }

  getExteriorInfo() {
    return this.scenePack?.exterior || null;
  }

  getStats() {
    return { ...this._stats, fpsMin: this._stats.fpsMin === 999 ? 0 : this._stats.fpsMin };
  }

  getZoneId() {
    return this._zoneId;
  }

  getLightingMode() {
    return this._lightingMode;
  }

  getZones() {
    return this.scenePack.blueprint.zones;
  }

  getExpansionSlots() {
    return this.scenePack.expansionSlots;
  }

  listFurniture() {
    return this.scenePack.listReplaceableFurniture();
  }

  listVariants(kind) {
    return listVariantsForKind(kind);
  }

  replaceFurniture(furnitureId, variantId) {
    const ok = this.scenePack.replaceFurniture(furnitureId, variantId);
    if (ok) this._furnitureOverrides[furnitureId] = variantId;
    return ok;
  }

  setLightingMode(mode) {
    const preset = LIGHT_PRESETS[mode] || LIGHT_PRESETS.dusk;
    this._lightingMode = mode in LIGHT_PRESETS ? mode : "dusk";
    const L = this.scenePack.lights;
    L.ambient.intensity = preset.ambient;
    L.hemi.intensity = preset.hemi;
    L.sun.intensity = preset.sun;
    L.coveBoost.intensity = preset.cove;
    this.renderer.toneMappingExposure = preset.exposure;
    this.scenePack.exterior.api?.setMood?.(preset.exterior);
    // 가구 램프 강도
    this.scenePack.furnitureRoot.traverse((o) => {
      if (o.isLight && (o.name === "lamp_light" || o.name === "pendant_light")) {
        o.intensity = mode === "night" ? 0.95 : mode === "day" ? 0.25 : 0.55;
      }
    });
  }

  async goToZone(zoneId) {
    const zone = this.scenePack.zones[zoneId];
    if (!zone) return false;
    this._zoneId = zoneId;
    await this.rig.flyTo(zone.camera.position, zone.camera.target, 720);
    return true;
  }

  resize() {
    if (this._disposed) return;
    const parent = this.container;
    const w = Math.max(1, parent.clientWidth || window.innerWidth);
    const h = Math.max(1, parent.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
  }

  _emitStats() {
    this.options.onStats?.(this.getStats());
  }

  _loop(ts) {
    if (this._disposed) return;
    this._raf = requestAnimationFrame(this._loop);
    if (!this._lastTs) this._lastTs = ts;
    const dt = Math.min(0.05, (ts - this._lastTs) / 1000);
    this._lastTs = ts;

    this.rig.update(dt);
    this.scenePack.character.update(dt);
    this.renderer.render(this.scene, this.camera);

    this._stats.frames += 1;
    if (this._stats.firstFrameMs == null) {
      this._stats.firstFrameMs = Math.round(performance.now() - this._bootTs);
      this._emitStats();
    }

    this._fpsWindowFrames += 1;
    if (!this._fpsWindowStart) this._fpsWindowStart = ts;
    const elapsed = ts - this._fpsWindowStart;
    if (elapsed >= 500) {
      const fps = (this._fpsWindowFrames * 1000) / elapsed;
      this._stats.fps = Math.round(fps * 10) / 10;
      this._stats.fpsMin = Math.min(this._stats.fpsMin, this._stats.fps);
      this._stats.fpsSamples.push(this._stats.fps);
      if (this._stats.fpsSamples.length > 40) this._stats.fpsSamples.shift();
      this._fpsWindowStart = ts;
      this._fpsWindowFrames = 0;
      this._emitStats();
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.rig.controls.removeEventListener("start", this._onControlsStart);
    this.rig.controls.removeEventListener("end", this._onControlsEnd);
    this.rig.dispose();
    this.scenePack.dispose();
    this.scene.clear();
    this.renderer.dispose();
    if (this.canvas?.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
