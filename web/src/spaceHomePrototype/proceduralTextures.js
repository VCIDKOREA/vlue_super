/**
 * Canvas 프로시저럴 텍스처 — 외부 이미지·네트워크 없이 고급 마감 표현.
 */

function makeCanvas(size = 256) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

/** @returns {HTMLCanvasElement} */
export function createWoodFloorCanvas(size = 512) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#9a7349";
  ctx.fillRect(0, 0, size, size);
  const plank = size / 8;
  for (let y = 0; y < size; y += plank) {
    const shade = 0.88 + ((y / plank) % 3) * 0.04;
    ctx.fillStyle = `rgba(${140 * shade},${100 * shade},${55 * shade},1)`;
    ctx.fillRect(0, y, size, plank - 1);
    for (let x = 0; x < size; x += 2) {
      const n = Math.sin(x * 0.07 + y * 0.02) * 8;
      ctx.fillStyle = `rgba(60,35,15,${0.04 + (Math.abs(n) % 5) * 0.01})`;
      ctx.fillRect(x, y + 2, 1, plank - 4);
    }
    ctx.strokeStyle = "rgba(40,25,12,0.25)";
    ctx.beginPath();
    ctx.moveTo(0, y + plank - 0.5);
    ctx.lineTo(size, y + plank - 0.5);
    ctx.stroke();
  }
  return c;
}

export function createPolishedTileCanvas(size = 512) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  const tile = size / 4;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const warm = 210 + ((x + y) % 17);
      ctx.fillStyle = `rgb(${warm},${warm - 8},${warm - 16})`;
      ctx.fillRect(x, y, tile - 2, tile - 2);
      ctx.strokeStyle = "rgba(160,150,140,0.45)";
      ctx.strokeRect(x + 0.5, y + 0.5, tile - 2, tile - 2);
      const g = ctx.createRadialGradient(x + tile * 0.3, y + tile * 0.3, 4, x + tile / 2, y + tile / 2, tile);
      g.addColorStop(0, "rgba(255,255,255,0.18)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, tile, tile);
    }
  }
  return c;
}

export function createFabricCanvas(base = "#5a6570", size = 256) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1200; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.05})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  return c;
}

export function createRugCanvas(size = 512) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.55);
  g.addColorStop(0, "#c4a574");
  g.addColorStop(0.55, "#8b5e3c");
  g.addColorStop(1, "#5c3a24");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(255,230,190,0.35)";
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, size - 80, size - 80);
  return c;
}

export function createTvSampleCanvas(size = 512) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, "#0b1a2e");
  g.addColorStop(0.5, "#1a3a55");
  g.addColorStop(1, "#0e2038");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "rgba(94,196,200,0.9)";
  ctx.font = "bold 42px sans-serif";
  ctx.fillText("VLUÉ LIVE", 120, 230);
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = "22px sans-serif";
  ctx.fillText("Sample Preview · Prototype", 110, 280);
  ctx.fillStyle = "rgba(255,120,80,0.85)";
  ctx.beginPath();
  ctx.arc(70, 220, 14, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

export function canvasToTexture(THREE, canvas, opts = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = opts.anisotropy || 4;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  return tex;
}
