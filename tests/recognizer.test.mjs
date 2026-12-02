// 识别引擎批量测试：随机生成多种血压计屏幕图像，统计识别准确率。
// 运行: node tests/recognizer.test.mjs [样本数] [--png]
import { writeFileSync, mkdirSync } from 'node:fs';
import { recognize } from '../js/recognizer.js';
import { renderDisplay, rng } from './synth.mjs';
import { encodePNG } from './png.mjs';

const N = parseInt(process.argv[2] || '60', 10);
const savePng = process.argv.includes('--png');
const R = rng(20261202);
const pick = (a, b) => a + R() * (b - a);
const int = (a, b) => Math.floor(pick(a, b + 1));

let okAll = 0, okSys = 0, okDia = 0, okPulse = 0, totalMs = 0;
const fails = [];
if (savePng) mkdirSync(new URL('./out/', import.meta.url), { recursive: true });

for (let i = 0; i < N; i++) {
  const sys = int(90, 190), dia = int(55, Math.min(115, sys - 20)), pulse = int(48, 120);
  const params = {
    seed: i + 1, sys, dia, pulse,
    W: R() < 0.5 ? 900 : 1200, H: R() < 0.5 ? 1200 : 1000,
    slant: pick(0, 0.2),
    stroke: pick(0.09, 0.16),
    digitScale: pick(0.24, 0.32),
    digitWidth: pick(0.48, 0.62),
    digitGap: pick(0.12, 0.25),
    pulseScale: pick(0.4, 0.7),
    contrast: pick(0.45, 1),
    ghost: R() < 0.4 ? pick(0.05, 0.15) : 0,
    inverse: R() < 0.15,
    noise: pick(2, 14),
    glare: R() < 0.3 ? pick(0.1, 0.35) : 0,
    rotDeg: pick(-4, 4),
    lightX: pick(0, 0.6), lightY: pick(0, 0.6),
    lcd: R() < 0.5 ? [0.12, 0.22, 0.88, 0.58] : [pick(0.15, 0.3), pick(0.15, 0.35), pick(0.7, 0.85), pick(0.5, 0.6)],
  };
  const img = renderDisplay(params);
  const res = recognize(img);
  totalMs += res.elapsed;
  const s = res.sys === sys, d = res.dia === dia, p = res.pulse === pulse;
  okSys += s; okDia += d; okPulse += p;
  if (s && d && p) okAll++;
  else fails.push({ i, want: `${sys}/${dia} ${pulse}`, got: `${res.sys}/${res.dia} ${res.pulse}`, conf: res.confidence, dbg: res.debug && { pol: res.debug.polarity, shear: res.debug.shear, D: res.debug.D, rect: res.debug.rect }, params: { slant: params.slant.toFixed(2), stroke: params.stroke.toFixed(2), contrast: params.contrast.toFixed(2), ghost: params.ghost && params.ghost.toFixed(2), inverse: params.inverse, glare: params.glare && params.glare.toFixed(2), rot: params.rotDeg.toFixed(1) } });
  if (savePng && (i < 4 || !(s && d && p))) writeFileSync(new URL(`./out/case-${i}.png`, import.meta.url), encodePNG(img));
}

const pct = (v) => ((v / N) * 100).toFixed(1) + '%';
console.log(`样本 ${N}  全部正确 ${pct(okAll)}  收缩压 ${pct(okSys)}  舒张压 ${pct(okDia)}  脉搏 ${pct(okPulse)}  平均耗时 ${(totalMs / N).toFixed(0)}ms`);
for (const f of fails.slice(0, 15)) console.log(JSON.stringify(f));
