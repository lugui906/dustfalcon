// 尘隼行动 — 程序化贴图（全部由 Canvas 生成，无外部资源）
import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function tex(canvas, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function grain(ctx, w, h, amount = 18, seed = 7) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const r = rng(seed);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount * 2;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function blotches(ctx, w, h, count, colors, minR, maxR, alpha = 0.25, seed = 3) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.5 + r() * 0.7);
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    ctx.beginPath();
    const x = r() * w;
    const y = r() * h;
    const rad = minR + r() * (maxR - minR);
    ctx.ellipse(x, y, rad, rad * (0.5 + r() * 0.8), r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function hex(c) {
  return `#${c.toString(16).padStart(6, '0')}`;
}

function shade(hexColor, f) {
  const n = parseInt(hexColor.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) * f)) | 0;
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) * f)) | 0;
  const b = Math.max(0, Math.min(255, (n & 255) * f)) | 0;
  return `rgb(${r},${g},${b})`;
}

// ───────────────────────── 沙地 ─────────────────────────
export function sandTexture() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c49a63';
  ctx.fillRect(0, 0, S, S);
  blotches(ctx, S, S, 90, ['#d2ab75', '#b58a55', '#cfa26b', '#a97f4b'], 12, 70, 0.22, 11);
  // 风纹
  const r = rng(21);
  for (let i = 0; i < 46; i++) {
    const y = r() * S;
    ctx.strokeStyle = r() > 0.5 ? 'rgba(236,206,158,0.20)' : 'rgba(128,94,56,0.16)';
    ctx.lineWidth = 1 + r() * 2.2;
    ctx.beginPath();
    for (let x = -10; x <= S + 10; x += 12) {
      const yy = y + Math.sin((x / S) * Math.PI * 2 + i) * (4 + r() * 5) + Math.sin(x * 0.05 + i * 3) * 3;
      if (x === -10) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  // 小石子
  for (let i = 0; i < 420; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 0.6 + r() * 1.8;
    ctx.fillStyle = r() > 0.45 ? 'rgba(96,72,46,0.55)' : 'rgba(228,202,160,0.55)';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  grain(ctx, S, S, 13, 5);
  return tex(c, { repeat: [26, 26] });
}

// ───────────────────────── 混凝土 ─────────────────────────
export function concreteTexture(seed = 2) {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9a968c';
  ctx.fillRect(0, 0, S, S);
  blotches(ctx, S, S, 50, ['#8b877c', '#a8a499', '#7d796f', '#b0aa9c'], 10, 50, 0.28, seed);
  const r = rng(seed * 13 + 1);
  // 裂纹
  for (let i = 0; i < 4; i++) {
    let x = r() * S;
    let y = r() * S;
    ctx.strokeStyle = 'rgba(50,48,44,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (r() - 0.5) * 34;
      y += (r() - 0.4) * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 流痕
  for (let i = 0; i < 8; i++) {
    const x = r() * S;
    const w = 2 + r() * 8;
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, 'rgba(70,62,50,0.32)');
    g.addColorStop(1, 'rgba(70,62,50,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, S * (0.4 + r() * 0.5));
  }
  grain(ctx, S, S, 16, seed);
  return tex(c, { repeat: [1, 1] });
}

// ───────────────────────── 木箱 ─────────────────────────
export function crateTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a07a48';
  ctx.fillRect(0, 0, S, S);
  const r = rng(33);
  // 木板
  for (let y = 0; y < S; y += 42) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,220,160' : '80,52,24'},${0.06 + r() * 0.08})`;
    ctx.fillRect(0, y, S, 40);
    ctx.fillStyle = 'rgba(48,30,14,0.55)';
    ctx.fillRect(0, y + 40, S, 3);
  }
  // 木纹
  for (let i = 0; i < 120; i++) {
    ctx.strokeStyle = `rgba(${r() > 0.5 ? '60,38,18' : '224,186,124'},${0.10 + r() * 0.16})`;
    ctx.lineWidth = 0.8 + r() * 1.2;
    const y = r() * S;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(S * 0.3, y + (r() - 0.5) * 10, S * 0.7, y + (r() - 0.5) * 10, S, y + (r() - 0.5) * 6);
    ctx.stroke();
  }
  // 边框
  ctx.strokeStyle = '#6b4b28';
  ctx.lineWidth = 16;
  ctx.strokeRect(8, 8, S - 16, S - 16);
  ctx.strokeStyle = 'rgba(255,226,170,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(17, 17, S - 34, S - 34);
  // 斜撑
  ctx.strokeStyle = '#73522d';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(22, S - 22);
  ctx.lineTo(S - 22, 22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,226,170,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(26, S - 30);
  ctx.lineTo(S - 30, 26);
  ctx.stroke();
  // 喷码
  ctx.save();
  ctx.translate(S / 2, S / 2 + 6);
  ctx.rotate(-0.04);
  ctx.fillStyle = 'rgba(30,22,12,0.62)';
  ctx.font = 'bold 30px "DejaVu Sans Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DF·07', 0, 0);
  ctx.font = 'bold 12px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('SUPPLY · 12.4KG', 0, 20);
  ctx.restore();
  grain(ctx, S, S, 14, 9);
  return tex(c, { repeat: [1, 1] });
}

// ───────────────────────── 集装箱（瓦楞铁皮） ─────────────────────────
export function containerTexture(color) {
  const W = 512;
  const H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const base = hex(color);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  // 竖向波纹
  for (let x = 0; x < W; x += 16) {
    const g = ctx.createLinearGradient(x, 0, x + 16, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.34)');
    g.addColorStop(0.32, 'rgba(255,255,255,0.14)');
    g.addColorStop(0.58, 'rgba(0,0,0,0.02)');
    g.addColorStop(1, 'rgba(0,0,0,0.36)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 16, H);
  }
  // 顶部/底部阴影与框梁
  const vg = ctx.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, 'rgba(255,255,255,0.14)');
  vg.addColorStop(0.12, 'rgba(0,0,0,0)');
  vg.addColorStop(0.82, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(12,14,14,0.55)';
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 18, W, 18);
  ctx.fillRect(0, 0, 12, H);
  ctx.fillRect(W - 12, 0, 12, H);
  // 锈蚀
  const r = rng(color & 0xffff);
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = H - r() * H * 0.55;
    ctx.fillStyle = `rgba(${96 + r() * 40 | 0},${46 + r() * 20 | 0},22,${0.12 + r() * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 2 + r() * 14, 3 + r() * 22, r(), 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 10; i++) {
    const x = r() * W;
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    g.addColorStop(0, 'rgba(86,42,20,0.4)');
    g.addColorStop(1, 'rgba(86,42,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + r() * 4, H * (0.3 + r() * 0.5));
  }
  // 白色喷码
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = '#e9e4d2';
  ctx.font = 'bold 34px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('DFL', 34, 66);
  ctx.font = 'bold 16px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('DUSTFALCON LOGISTICS', 36, 90);
  ctx.font = 'bold 13px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('SECTOR 07', 36, H - 34);
  ctx.fillText('MAX GROSS 30480 KG', 300, H - 34);
  ctx.restore();
  grain(ctx, W, H, 12, 17);
  return tex(c, { repeat: [1, 1] });
}

// ───────────────────────── 围墙 ─────────────────────────
export function wallTexture() {
  const W = 512;
  const H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8d877b';
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, W, H, 40, ['#7c776b', '#9b9587', '#6e6a60', '#a29b8c'], 14, 60, 0.25, 41);
  // 混凝土板缝
  for (let x = 0; x <= W; x += 128) {
    ctx.fillStyle = 'rgba(28,26,22,0.55)';
    ctx.fillRect(x - 2, 0, 4, H);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x + 2, 0, 2, H);
  }
  // 顶部压顶与底部
  ctx.fillStyle = 'rgba(24,24,22,0.6)';
  ctx.fillRect(0, 0, W, 18);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 18, W, 4);
  // 黄黑警示条
  const stripeY = H - 58;
  for (let x = -40; x < W + 40; x += 40) {
    ctx.fillStyle = (x / 40) % 2 === 0 ? 'rgba(228,168,52,0.88)' : 'rgba(20,20,20,0.88)';
    ctx.beginPath();
    ctx.moveTo(x, stripeY + 26);
    ctx.lineTo(x + 20, stripeY + 26);
    ctx.lineTo(x + 40, stripeY);
    ctx.lineTo(x + 20, stripeY);
    ctx.closePath();
    ctx.fill();
  }
  // 喷字
  ctx.save();
  ctx.fillStyle = 'rgba(234,228,208,0.72)';
  ctx.font = 'bold 74px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('SECTOR 07', 150, 120);
  ctx.font = 'bold 18px "DejaVu Sans Condensed", sans-serif';
  ctx.fillText('RESTRICTED AREA · DUSTFALCON OUTPOST', 154, 148);
  ctx.restore();
  // 水渍
  const r = rng(88);
  for (let i = 0; i < 14; i++) {
    const x = r() * W;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(58,48,34,0.38)');
    g.addColorStop(1, 'rgba(58,48,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 3 + r() * 10, H * (0.35 + r() * 0.5));
  }
  grain(ctx, W, H, 15, 23);
  return tex(c, { repeat: [1, 1] });
}

// ───────────────────────── 沙袋 ─────────────────────────
export function burlapTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a9976c';
  ctx.fillRect(0, 0, S, S);
  const r = rng(64);
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(70,58,34,0.22)' : 'rgba(230,216,176,0.22)';
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  for (let y = 0; y < S; y += 4) {
    ctx.fillStyle = 'rgba(60,48,28,0.12)';
    ctx.fillRect(0, y, S, 1);
  }
  for (let x = 0; x < S; x += 4) {
    ctx.fillStyle = 'rgba(240,226,188,0.08)';
    ctx.fillRect(x, 0, 1, S);
  }
  grain(ctx, S, S, 14, 31);
  return tex(c, { repeat: [2, 1] });
}

// ───────────────────────── 金属 / 枪械 / 布料 ─────────────────────────
export function metalTexture(base = '#3c4247') {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const r = rng(54);
  for (let i = 0; i < 260; i++) {
    ctx.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 0.6;
    const y = r() * S;
    ctx.beginPath();
    ctx.moveTo(r() * S * 0.4, y);
    ctx.lineTo(r() * S * 0.6 + S * 0.4, y + (r() - 0.5) * 2);
    ctx.stroke();
  }
  grain(ctx, S, S, 8, 2);
  return tex(c, { repeat: [1, 1] });
}

export function camoTexture(cols = ['#5e5c46', '#44493a', '#767055', '#35382d']) {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = cols[0];
  ctx.fillRect(0, 0, S, S);
  const r = rng(77);
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = cols[1 + Math.floor(r() * (cols.length - 1))];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    const x = r() * S;
    const y = r() * S;
    const rad = 6 + r() * 15;
    ctx.ellipse(x, y, rad, rad * (0.35 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  grain(ctx, S, S, 10, 6);
  return tex(c, { repeat: [2, 2] });
}

export function fabricTexture(base = '#2f3330') {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const r = rng(17);
  for (let y = 0; y < S; y += 2) {
    for (let x = (y / 2) % 2; x < S; x += 2) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.10)';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  grain(ctx, S, S, 6, 3);
  return tex(c, { repeat: [3, 3] });
}

// ───────────────────────── 特效精灵 ─────────────────────────
export function flashTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.18, 'rgba(255,224,140,0.95)');
  g.addColorStop(0.45, 'rgba(255,150,50,0.45)');
  g.addColorStop(1, 'rgba(255,110,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // 星芒
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(S / 2, S / 2);
  for (let i = 0; i < 6; i++) {
    ctx.rotate((Math.PI * 2) / 6 + 0.2);
    const lg = ctx.createLinearGradient(0, 0, S * 0.5, 0);
    lg.addColorStop(0, 'rgba(255,240,190,0.9)');
    lg.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(S * 0.48, 0);
    ctx.lineTo(0, 5);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowTexture() {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function reticleTexture(kind = 'dot') {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  if (kind === 'dot') {
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, 22);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,60,50,1)');
    g.addColorStop(0.5, 'rgba(255,40,30,0.55)');
    g.addColorStop(1, 'rgba(255,30,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(S / 2 - 24, S / 2 - 24, 48, 48);
  } else {
    ctx.strokeStyle = '#0a0a0a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(S / 2 - 44, S / 2);
    ctx.lineTo(S / 2 - 11, S / 2);
    ctx.moveTo(S / 2 + 11, S / 2);
    ctx.lineTo(S / 2 + 44, S / 2);
    ctx.moveTo(S / 2, S / 2 - 44);
    ctx.lineTo(S / 2, S / 2 - 11);
    ctx.moveTo(S / 2, S / 2 + 11);
    ctx.lineTo(S / 2, S / 2 + 44);
    ctx.stroke();
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 3, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 1; i <= 5; i++) {
      ctx.fillRect(S / 2 - 12 - i * 7, S / 2 - 1.5, 4, 3);
      ctx.fillRect(S / 2 + 8 + i * 7, S / 2 - 1.5, 4, 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function skyTexture() {
  const c = makeCanvas(16, 512);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#253a57');
  g.addColorStop(0.32, '#567394');
  g.addColorStop(0.52, '#c99a6e');
  g.addColorStop(0.6, '#efc08a');
  g.addColorStop(0.72, '#d8a874');
  g.addColorStop(1, '#9e7c55');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function cloudTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(101);
  // 铺出 2x2 平铺的干燥云层，带一点沙尘的暖色
  for (let i = 0; i < 140; i++) {
    const x = r() * S;
    const y = 30 + r() * (S - 90);
    const rad = 14 + r() * 42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.05 + r() * 0.10;
    g.addColorStop(0, `rgba(255,236,210,${a})`);
    g.addColorStop(0.6, `rgba(240,206,168,${a * 0.55})`);
    g.addColorStop(1, 'rgba(240,206,168,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
