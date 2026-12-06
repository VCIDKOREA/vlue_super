/**
 * 캐릭터용 Canvas 프로시저럴 텍스처 (외부 에셋 없음).
 */

function makeCanvas(w, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** 세미 리얼 얼굴 — UV sphere 정면(u≈0.25~0.75, v≈0.35~0.75)에 맞춤 */
export function createFaceCanvas(size = 512) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  const skin = "#e8c4a8";
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, size, size);

  // 볼터치
  const blush = (x, y) => {
    const g = ctx.createRadialGradient(x, y, 4, x, y, size * 0.08);
    g.addColorStop(0, "rgba(230,120,130,0.35)");
    g.addColorStop(1, "rgba(230,120,130,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.08, 0, Math.PI * 2);
    ctx.fill();
  };
  blush(size * 0.32, size * 0.58);
  blush(size * 0.68, size * 0.58);

  // 눈 (좌/우) — Sphere 기본 UV에서 정면 중앙 부근
  const eye = (cx, cy) => {
    // 흰자
    ctx.fillStyle = "#f7f4ef";
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.055, size * 0.038, 0, 0, Math.PI * 2);
    ctx.fill();
    // 홍채
    const iris = ctx.createRadialGradient(cx, cy, 1, cx, cy, size * 0.028);
    iris.addColorStop(0, "#5a3a28");
    iris.addColorStop(0.55, "#3d2418");
    iris.addColorStop(1, "#1a100c");
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.028, 0, Math.PI * 2);
    ctx.fill();
    // 동공
    ctx.fillStyle = "#0a0605";
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.012, 0, Math.PI * 2);
    ctx.fill();
    // 하이라이트
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(cx - size * 0.01, cy - size * 0.01, size * 0.007, 0, Math.PI * 2);
    ctx.fill();
    // 속눈썹 곡선
    ctx.strokeStyle = "#2a1a14";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 2, size * 0.058, size * 0.042, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  };
  eye(size * 0.38, size * 0.48);
  eye(size * 0.62, size * 0.48);

  // 눈썹
  ctx.strokeStyle = "#4a3228";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(size * 0.3, size * 0.4);
  ctx.quadraticCurveTo(size * 0.38, size * 0.37, size * 0.46, size * 0.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(size * 0.54, size * 0.4);
  ctx.quadraticCurveTo(size * 0.62, size * 0.37, size * 0.7, size * 0.4);
  ctx.stroke();

  // 코 음영
  ctx.strokeStyle = "rgba(160,110,90,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.52);
  ctx.quadraticCurveTo(size * 0.52, size * 0.58, size * 0.5, size * 0.6);
  ctx.stroke();

  // 입
  ctx.strokeStyle = "#c4787a";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(size * 0.44, size * 0.68);
  ctx.quadraticCurveTo(size * 0.5, size * 0.72, size * 0.56, size * 0.68);
  ctx.stroke();
  ctx.fillStyle = "rgba(220,140,140,0.35)";
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.695, size * 0.035, size * 0.012, 0, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

/** 크림 니트 골지 */
export function createKnitCanvas(size = 256) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f0e6d8";
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? "rgba(200,185,165,0.35)" : "rgba(255,250,240,0.25)";
    ctx.fillRect(x, 0, 2, size);
  }
  for (let y = 0; y < size; y += 6) {
    ctx.fillStyle = "rgba(180,165,145,0.12)";
    ctx.fillRect(0, y, size, 1);
  }
  return c;
}

/** 브라운 체크 플리츠 */
export function createPlaidCanvas(size = 256) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#8b6a4a";
  ctx.fillRect(0, 0, size, size);
  const step = size / 8;
  for (let i = 0; i < 8; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(60,40,28,0.35)" : "rgba(210,190,160,0.22)";
    ctx.fillRect(i * step, 0, step * 0.35, size);
    ctx.fillRect(0, i * step, size, step * 0.35);
  }
  ctx.strokeStyle = "rgba(255,240,220,0.25)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 8; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }
  return c;
}

/** 흰 스니커 측면 디테일 */
export function createShoeCanvas(size = 128) {
  const c = makeCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f5f5f5";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#e8e8e8";
  ctx.fillRect(0, size * 0.55, size, size * 0.45);
  ctx.strokeStyle = "#ccc";
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, size - 8, size - 8);
  return c;
}

export function canvasToMap(THREE, canvas, opts = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  if (opts.noRepeat) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}
