// 真实照片回归测试：tests/real/*.jpg，正确读数写在 tests/real/truth.json
// 运行: node tests/real.test.mjs [--debug]   （用 macOS 自带 sips 解码 JPEG）
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recognize } from '../js/recognizer.js';
import { encodePNG } from './png.mjs';
import { loadJpeg } from './jpeg.mjs';

const dir = fileURLToPath(new URL('./real/', import.meta.url));
const outDir = fileURLToPath(new URL('./out/', import.meta.url));
const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8'));
const debug = process.argv.includes('--debug');
const only = process.argv.find((a) => /^\d+$/.test(a));
const rot = +(process.env.ROT || 0); // 把照片顺时针旋转 ROT 度后再识别，模拟横拍/倒拍

function rotate(img, deg) {
  const q = ((deg / 90) % 4 + 4) % 4;
  if (!q) return img;
  const { width: W, height: H, data } = img;
  const w = q % 2 ? H : W, h = q % 2 ? W : H;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [nx, ny] = q === 1 ? [H - 1 - y, x] : q === 2 ? [W - 1 - x, H - 1 - y] : [y, W - 1 - x];
    out.set(data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (ny * w + nx) * 4);
  }
  return { width: w, height: h, data: out };
}
mkdirSync(outDir, { recursive: true });

function dumpMask(res, name) {
  if (!res.debug?.mask) return;
  const { mask, maskW: w, maskH: h, boxes } = res.debug;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = mask[i] ? 0 : 255; data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  const color = { sys: [230, 40, 40], dia: [40, 90, 230], pulse: [30, 170, 60], null: [220, 170, 0] };
  for (const b of boxes) {
    const c = color[b.role];
    for (let x = b.x0; x <= b.x1; x++) for (const y of [b.y0, b.y1]) data.set([...c, 255], (y * w + x) * 4);
    for (let y = b.y0; y <= b.y1; y++) for (const x of [b.x0, b.x1]) data.set([...c, 255], (y * w + x) * 4);
  }
  writeFileSync(join(outDir, `${name}-mask.png`), encodePNG({ width: w, height: h, data }));
}

let ok = 0, n = 0, fields = 0, ms = 0;
for (const file of readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort()) {
  const want = truth[file];
  if (!want || (only && !file.includes(only))) continue;
  const img = rotate(loadJpeg(join(dir, file)), rot);
  const res = recognize(img, { debug });
  const got = [res.sys, res.dia, res.pulse];
  const hit = want.map((v, i) => v === got[i]);
  n++; ms += res.elapsed;
  fields += hit.filter(Boolean).length;
  if (hit.every(Boolean)) ok++;
  console.log(`${hit.every(Boolean) ? '✓' : '✗'} ${file}  期望 ${want.join('/')}  识别 ${got.map((v) => v ?? '—').join('/')}  置信 ${res.confidence.sys}/${res.confidence.dia}/${res.confidence.pulse}  ${res.elapsed}ms` +
    (res.debug ? `  [区域 ${Object.values(res.debug.rect).map((v) => v.toFixed(2)).join(',')} 旋转${res.debug.rotation} ${res.debug.polarity} 斜切${res.debug.shear} D${res.debug.D}]` : ''));
  if (debug) dumpMask(res, file.replace(/\.\w+$/, ''));
}
console.log(`\n真实照片 ${n} 张：全对 ${ok}/${n}，字段正确 ${fields}/${n * 3}，平均 ${Math.round(ms / n)}ms`);
