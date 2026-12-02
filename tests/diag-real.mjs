// 调试真实照片：导出某区域的灰度图、二值图、清理后二值图
// 运行: [WIN=像素] [K=0.25] node tests/diag-real.mjs tests/real/omron-1.jpg [x y w h]
import { writeFileSync, mkdirSync } from 'node:fs';
import { _internals as I } from '../js/recognizer.js';
import { loadJpeg } from './jpeg.mjs';
import { encodePNG } from './png.mjs';

const [path, ...r] = process.argv.slice(2);
const rect = r.length === 4 ? { x: +r[0], y: +r[1], w: +r[2], h: +r[3] } : { x: 0, y: 0, w: 1, h: 1 };
const out = new URL('./out/', import.meta.url);
mkdirSync(out, { recursive: true });
const toPng = (arr, w, h, f) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = f(arr[i]); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  return encodePNG({ width: w, height: h, data: d });
};
const base = I.toGray(loadJpeg(path), 1400);
const reg = I.cropResample(base, rect, 560);
const { w, h } = reg;
const g = I.boxBlur3(reg.gray, w, h);
const win = (+process.env.WIN || Math.round(Math.min(w, h) / 5)) | 1;
const k = +process.env.K || 0.25;
// Sauvola: T = m * (1 + k * (s / 128 - 1))
const mean = I.localMean(g, w, h, win);
const sq = new Float32Array(w * h);
for (let i = 0; i < sq.length; i++) sq[i] = g[i] * g[i];
const mean2 = I.localMean(sq, w, h, win);
const mask = new Uint8Array(w * h);
for (let i = 0; i < mask.length; i++) {
  const s = Math.sqrt(Math.max(0, mean2[i] - mean[i] * mean[i]));
  mask[i] = g[i] < mean[i] * (1 + k * (s / 128 - 1)) ? 1 : 0;
}
const cleaned = I.cleanMask(mask, w, h) || new Uint8Array(w * h);
console.log({ w, h, win, k });
writeFileSync(new URL('diag-gray.png', out), toPng(g, w, h, (v) => v));
writeFileSync(new URL('diag-raw.png', out), toPng(mask, w, h, (v) => (v ? 0 : 255)));
writeFileSync(new URL('diag-clean.png', out), toPng(cleaned, w, h, (v) => (v ? 0 : 255)));
