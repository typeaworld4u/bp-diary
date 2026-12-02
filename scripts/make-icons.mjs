// 生成应用图标（纯 Node，无依赖）: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { encodePNG } from '../tests/png.mjs';

const BG_TOP = [52, 132, 255], BG_BOT = [22, 92, 220];
const WHITE = [255, 255, 255];
const LINE = [22, 92, 220];

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// ECG 折线（单位坐标 0..1）
const ECG = [[0.2, 0.53], [0.38, 0.53], [0.44, 0.42], [0.5, 0.66], [0.56, 0.36], [0.62, 0.53], [0.8, 0.53]];

function sample(u, v, rounded) {
  // 背景（圆角矩形或满铺）
  if (rounded) {
    const r = 0.22, cx = Math.min(Math.max(u, r), 1 - r), cy = Math.min(Math.max(v, r), 1 - r);
    if (Math.hypot(u - cx, v - cy) > r) return null;
  }
  let c = BG_TOP.map((a, k) => a + (BG_BOT[k] - a) * v);
  // 心形: (x²+y²-1)³ - x²y³ <= 0
  const x = (u - 0.5) / 0.27, y = -(v - 0.53) / 0.27 + 0.15;
  const q = x * x + y * y - 1;
  if (q * q * q - x * x * y * y * y <= 0) c = WHITE;
  // 心电线
  let d = Infinity;
  for (let i = 0; i < ECG.length - 1; i++) d = Math.min(d, segDist(u, v, ...ECG[i], ...ECG[i + 1]));
  if (d < 0.026) c = c === WHITE ? LINE : WHITE;
  return c;
}

function render(size, { rounded = false, pad = 0 } = {}) {
  const data = new Uint8ClampedArray(size * size * 4);
  const SS = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        let u = (px + (sx + 0.5) / SS) / size, v = (py + (sy + 0.5) / SS) / size;
        // 可遮罩图标需要安全边距：内容缩小到中间
        if (pad) { u = (u - pad) / (1 - 2 * pad); v = (v - pad) / (1 - 2 * pad); }
        const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        const c = inside ? sample(u, v, rounded) : BG_TOP.map((t, k) => t + (BG_BOT[k] - t) * Math.min(1, Math.max(0, v)));
        if (!c) continue;
        r += c[0]; g += c[1]; b += c[2]; a++;
      }
      const n = SS * SS, i = (py * size + px) * 4;
      if (a) { data[i] = r / a; data[i + 1] = g / a; data[i + 2] = b / a; }
      data[i + 3] = (a / n) * 255;
    }
  }
  return { width: size, height: size, data };
}

const out = new URL('../icons/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('icon-192.png', out), encodePNG(render(192, { rounded: true })));
writeFileSync(new URL('icon-512.png', out), encodePNG(render(512, { rounded: true })));
writeFileSync(new URL('maskable-512.png', out), encodePNG(render(512, { pad: 0.1 })));
writeFileSync(new URL('apple-touch-icon.png', out), encodePNG(render(180)));
console.log('icons written');
