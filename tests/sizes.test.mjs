// 多尺寸回归：手机上照片会先被缩放到不同大小再识别，结果不应随尺寸变化
// 运行: node tests/sizes.test.mjs [尺寸...]   默认 2000 1600 1400 1200 1000
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recognize } from '../js/recognizer.js';
import { loadJpeg } from './jpeg.mjs';

const dir = fileURLToPath(new URL('./real/', import.meta.url));
const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8'));
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (!sizes.length) sizes.push(2000, 1600, 1400, 1200, 1000);

/** 面积平均缩放（近似浏览器高质量缩放） */
export function resize(img, side) {
  const s = side / Math.max(img.width, img.height);
  if (s >= 1) return img;
  const w = Math.round(img.width * s), h = Math.round(img.height * s);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / s), y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) / s)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / s), x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) / s)));
      for (let c = 0; c < 4; c++) {
        let a = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) a += img.data[(yy * img.width + xx) * 4 + c];
        out[(y * w + x) * 4 + c] = a / ((y1 - y0) * (x1 - x0));
      }
    }
  }
  return { width: w, height: h, data: out };
}

let fields = 0, total = 0, ms = 0, worst = 0;
const bad = [];
for (const file of readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort()) {
  const want = truth[file];
  if (!want) continue;
  const img = loadJpeg(join(dir, file));
  for (const side of sizes) {
    const r = recognize(resize(img, side));
    const got = [r.sys, r.dia, r.pulse];
    const hit = want.filter((v, i) => v === got[i]).length;
    fields += hit; total += 3; ms += r.elapsed; worst = Math.max(worst, r.elapsed);
    if (hit < 3) bad.push(`${file}@${side}: ${got.map((v) => v ?? '—').join('/')}（应为 ${want.join('/')}）`);
  }
}
const n = total / 3;
console.log(bad.map((b) => '✗ ' + b).join('\n'));
console.log(`多尺寸：字段正确 ${fields}/${total}，平均 ${Math.round(ms / n)}ms，最慢 ${worst}ms`);
