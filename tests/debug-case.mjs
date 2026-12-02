// 调试单个合成样本：输出原图与识别使用的二值图（带数字框）
// 运行: node tests/debug-case.mjs <样本序号>   （与 recognizer.test.mjs 使用相同随机序列）
import { writeFileSync, mkdirSync } from 'node:fs';
import { recognize } from '../js/recognizer.js';
import { renderDisplay, rng } from './synth.mjs';
import { encodePNG } from './png.mjs';

const target = parseInt(process.argv[2] || '0', 10);
const R = rng(20261202);
const pick = (a, b) => a + R() * (b - a);
const int = (a, b) => Math.floor(pick(a, b + 1));
let params;
for (let i = 0; i <= target; i++) {
  const sys = int(90, 190), dia = int(55, Math.min(115, sys - 20)), pulse = int(48, 120);
  params = {
    seed: i + 1, sys, dia, pulse,
    W: R() < 0.5 ? 900 : 1200, H: R() < 0.5 ? 1200 : 1000,
    slant: pick(0, 0.2), stroke: pick(0.09, 0.16), digitScale: pick(0.24, 0.32), digitWidth: pick(0.48, 0.62),
    digitGap: pick(0.12, 0.25), pulseScale: pick(0.4, 0.7), contrast: pick(0.45, 1),
    ghost: R() < 0.4 ? pick(0.05, 0.15) : 0, inverse: R() < 0.15, noise: pick(2, 14),
    glare: R() < 0.3 ? pick(0.1, 0.35) : 0, rotDeg: pick(-4, 4), lightX: pick(0, 0.6), lightY: pick(0, 0.6),
    lcd: R() < 0.5 ? [0.12, 0.22, 0.88, 0.58] : [pick(0.15, 0.3), pick(0.15, 0.35), pick(0.7, 0.85), pick(0.5, 0.6)],
  };
}
const img = renderDisplay(params);
const res = recognize(img, { debug: true });
console.log('want', params.sys, params.dia, params.pulse, 'got', res.sys, res.dia, res.pulse, res.confidence, 'score', res.score);
const dir = new URL('./out/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`debug-${target}-img.png`, dir), encodePNG(img));
if (res.debug?.mask) {
  const { mask, maskW: w, maskH: h, boxes } = res.debug;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = mask[i] ? 0 : 255; data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  const color = { sys: [230, 40, 40], dia: [40, 90, 230], pulse: [30, 170, 60], null: [200, 160, 0] };
  for (const b of boxes) {
    const c = color[b.role];
    for (let x = b.x0; x <= b.x1; x++) for (const y of [b.y0, b.y1]) data.set([...c, 255], (y * w + x) * 4);
    for (let y = b.y0; y <= b.y1; y++) for (const x of [b.x0, b.x1]) data.set([...c, 255], (y * w + x) * 4);
  }
  writeFileSync(new URL(`debug-${target}-mask.png`, dir), encodePNG({ width: w, height: h, data }));
  console.log(JSON.stringify({ ...res.debug, mask: undefined, boxes: boxes.map((b) => `${b.digit}@${b.x0},${b.y0} ${b.x1 - b.x0 + 1}x${b.y1 - b.y0 + 1} c${b.conf} ${b.role || ''}`) }, null, 1));
}
