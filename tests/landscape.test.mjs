// 横向照片场景测试：宽画幅、近距离特写、屏幕旋转 90°/180°
import { recognize } from '../js/recognizer.js';
import { renderDisplay } from './synth.mjs';

function rotate(img, quarter) {
  // 顺时针旋转 quarter × 90°
  const { width: W, height: H, data } = img;
  const q = ((quarter % 4) + 4) % 4;
  if (!q) return img;
  const w = q % 2 ? H : W, h = q % 2 ? W : H;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let nx, ny;
    if (q === 1) { nx = H - 1 - y; ny = x; } else if (q === 2) { nx = W - 1 - x; ny = H - 1 - y; } else { nx = y; ny = W - 1 - x; }
    const s = (y * W + x) * 4, d = (ny * w + nx) * 4;
    out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

const cases = [];
const vals = [[128, 82, 71], [141, 93, 66], [117, 76, 88], [156, 101, 74], [109, 68, 59]];
vals.forEach(([sys, dia, pulse], i) => {
  const base = { sys, dia, pulse, seed: i + 1, slant: 0.1, noise: 6 };
  cases.push(['横向·常规', { ...base, W: 1600, H: 1200, lcd: [0.25, 0.15, 0.75, 0.7] }, 0]);
  cases.push(['横向·特写(屏占满)', { ...base, W: 1600, H: 1200, lcd: [0.08, 0.06, 0.92, 0.94] }, 0]);
  cases.push(['横向·超近特写', { ...base, W: 1600, H: 1200, lcd: [-0.05, -0.05, 1.05, 1.05] }, 0]);
  cases.push(['屏幕转90°', { ...base, W: 1200, H: 1600, lcd: [0.12, 0.22, 0.88, 0.58] }, 1]);
  cases.push(['屏幕转270°', { ...base, W: 1200, H: 1600, lcd: [0.12, 0.22, 0.88, 0.58] }, 3]);
  cases.push(['屏幕倒置180°', { ...base, W: 1600, H: 1200, lcd: [0.25, 0.15, 0.75, 0.7] }, 2]);
});
const byType = new Map();
for (const [name, p, rot] of cases) {
  const res = recognize(rotate(renderDisplay(p), rot));
  const ok = res.sys === p.sys && res.dia === p.dia && res.pulse === p.pulse;
  const t = byType.get(name) || { ok: 0, n: 0, ms: 0, ex: [] };
  t.n++; t.ok += ok; t.ms += res.elapsed;
  if (!ok) t.ex.push(`${p.sys}/${p.dia}/${p.pulse}→${res.sys}/${res.dia}/${res.pulse}`);
  byType.set(name, t);
}
for (const [name, t] of byType) console.log(`${name.padEnd(12)} ${t.ok}/${t.n}  ${Math.round(t.ms / t.n)}ms  ${t.ex.slice(0, 3).join('  ')}`);
