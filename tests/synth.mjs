// 合成血压计液晶屏图像，用于在没有真实照片的情况下测试识别引擎。
// 生成的是 RGBA 数据 { width, height, data }，与浏览器 ImageData 结构一致。

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIGIT_SEGS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

function segmentPolys(dw, D, t, gap) {
  const L = t / 2, R = dw - t / 2, T = t / 2, M = D / 2, B = D - t / 2, h = t / 2;
  const hseg = (x0, x1, y) => [[x0 + gap, y], [x0 + gap + h, y - h], [x1 - gap - h, y - h], [x1 - gap, y], [x1 - gap - h, y + h], [x0 + gap + h, y + h]];
  const vseg = (x, y0, y1) => [[x, y0 + gap], [x + h, y0 + gap + h], [x + h, y1 - gap - h], [x, y1 - gap], [x - h, y1 - gap - h], [x - h, y0 + gap + h]];
  return { a: hseg(L, R, T), b: vseg(R, T, M), c: vseg(R, M, B), d: hseg(L, R, B), e: vseg(L, M, B), f: vseg(L, T, M), g: hseg(L, R, M) };
}

function inPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

class Canvas {
  constructor(W, H) {
    this.W = W; this.H = H;
    this.buf = new Float32Array(W * H * 3);
  }
  fillPoly(poly, color, alpha = 1) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.W - 1, Math.ceil(x1)); y1 = Math.min(this.H - 1, Math.ceil(y1));
    const ss = [0.25, 0.75];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let cov = 0;
        for (const sy of ss) for (const sx of ss) if (inPoly(x + sx, y + sy, poly)) cov++;
        if (!cov) continue;
        const a = (cov / 4) * alpha, p = (y * this.W + x) * 3;
        for (let k = 0; k < 3; k++) this.buf[p + k] = this.buf[p + k] * (1 - a) + color[k] * a;
      }
    }
  }
}

/**
 * @param {object} o
 * @param {number} o.sys @param {number} o.dia @param {number} o.pulse
 */
export function renderDisplay(o) {
  const r = rng(o.seed ?? 1);
  const W = o.W ?? 900, H = o.H ?? 1200;
  const cv = new Canvas(W, H);
  const rot = ((o.rotDeg ?? 0) * Math.PI) / 180;
  const cx = W / 2, cy = H / 2;
  const T = ([x, y]) => [cx + (x - cx) * Math.cos(rot) - (y - cy) * Math.sin(rot), cy + (x - cx) * Math.sin(rot) + (y - cy) * Math.cos(rot)];
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(T);

  const inverse = !!o.inverse;
  const body = o.bodyColor ?? [215, 215, 210];
  for (let i = 0; i < W * H; i++) { cv.buf[i * 3] = body[0]; cv.buf[i * 3 + 1] = body[1]; cv.buf[i * 3 + 2] = body[2]; }
  // 一些机身上的按钮/文字干扰
  cv.fillPoly(rect(W * 0.3, H * 0.72, W * 0.7, H * 0.82), [120, 130, 140]);
  cv.fillPoly(rect(W * 0.35, H * 0.1, W * 0.65, H * 0.13), [90, 90, 95]);

  const lx0 = W * (o.lcd?.[0] ?? 0.12), ly0 = H * (o.lcd?.[1] ?? 0.22), lx1 = W * (o.lcd?.[2] ?? 0.88), ly1 = H * (o.lcd?.[3] ?? 0.58);
  const LW = lx1 - lx0, LH = ly1 - ly0;
  const frame = [60, 60, 65];
  cv.fillPoly(rect(lx0 - 14, ly0 - 14, lx1 + 14, ly1 + 14), frame);
  const lcdBg = inverse ? [25, 45, 90] : (o.lcdColor ?? [168, 178, 160]);
  const ink = inverse ? [215, 235, 255] : (o.inkColor ?? [45, 52, 48]);
  cv.fillPoly(rect(lx0, ly0, lx1, ly1), lcdBg);

  const contrast = o.contrast ?? 1;
  const inkC = ink.map((v, k) => lcdBg[k] + (v - lcdBg[k]) * contrast);
  const pScale0 = o.pulseScale ?? 0.5;
  // 保证 收缩压 + 舒张压 + 脉搏 三行都能放进液晶屏
  const D = LH * Math.min(o.digitScale ?? 0.3, 0.75 / (2 + pScale0));
  const dw = D * (o.digitWidth ?? 0.56);
  const cell = dw + D * (o.digitGap ?? 0.18);
  const t = D * (o.stroke ?? 0.13);
  const gap = D * 0.018;
  const slant = o.slant ?? 0.12;
  const ghost = o.ghost ?? 0;
  const rightX = lx1 - LW * 0.08;

  const drawNumber = (value, top, Dh, scale) => {
    const str = String(value);
    const dwh = dw * scale, cellh = cell * scale, th = t * scale;
    const polys = segmentPolys(dwh, Dh, th, gap * scale);
    for (let pos = 0; pos < 3; pos++) {
      const idx = str.length - 3 + pos; // 右对齐，三位数位
      const left = rightX - (3 - pos) * cellh + (cellh - dwh);
      const lit = idx >= 0 ? DIGIT_SEGS[str[idx]] : '';
      for (const s of 'abcdefg') {
        const on = lit.includes(s);
        if (!on && !ghost) continue;
        const poly = polys[s].map(([x, y]) => T([left + x + slant * (Dh - y), top + y]));
        cv.fillPoly(poly, inkC, on ? 1 : ghost);
      }
    }
  };
  const sysTop = ly0 + LH * 0.07;
  const diaTop = sysTop + D + LH * 0.07;
  const pScale = o.pulseScale ?? 0.5;
  const pTop = diaTop + D + LH * 0.05;
  drawNumber(o.sys, sysTop, D, 1);
  drawNumber(o.dia, diaTop, D, 1);
  if (o.pulse != null) drawNumber(o.pulse, pTop, D * pScale, pScale);

  // 标签 SYS / DIA / PUL（用小块模拟文字）、心形图标、mmHg
  const lab = (x, y, s) => {
    for (let k = 0; k < 3; k++) cv.fillPoly(rect(x + k * s * 0.9, y, x + k * s * 0.9 + s * 0.6, y + s), inkC);
  };
  lab(lx0 + LW * 0.05, sysTop + D * 0.1, D * 0.16);
  lab(lx0 + LW * 0.05, diaTop + D * 0.1, D * 0.16);
  lab(lx0 + LW * 0.05, sysTop + D * 0.75, D * 0.1);
  const hx = lx0 + LW * 0.42, hy = pTop + D * pScale * 0.3, hs = D * 0.12;
  cv.fillPoly([[hx, hy], [hx + hs, hy - hs * 0.6], [hx + 2 * hs, hy], [hx + hs, hy + hs]].map(T), inkC);
  // 电池/记忆图标
  cv.fillPoly(rect(lx0 + LW * 0.05, ly1 - LH * 0.12, lx0 + LW * 0.14, ly1 - LH * 0.06), inkC);

  // 光照渐变、反光、噪声
  const gx = (o.lightX ?? 0.3) * (r() - 0.5), gy = (o.lightY ?? 0.3) * (r() - 0.5);
  const glare = o.glare ?? 0;
  const gcx = lx0 + LW * r(), gcy = ly0 + LH * r(), grad = LW * 0.12;
  const noise = o.noise ?? 6;
  const out = new Uint8ClampedArray(W * H * 4);
  let spare = null;
  const gauss = () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u, v, s;
    do { u = r() * 2 - 1; v = r() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt((-2 * Math.log(s)) / s);
    spare = v * m;
    return u * m;
  };
  const bright = o.brightness ?? 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const light = bright * (1 + gx * (x / W - 0.5) * 2 + gy * (y / H - 0.5) * 2);
      const dd = Math.hypot(x - gcx, (y - gcy) * 1.6);
      const gl = glare * Math.exp(-(dd * dd) / (2 * grad * grad));
      const p = (y * W + x) * 3, q = (y * W + x) * 4;
      const n = gauss() * noise;
      for (let k = 0; k < 3; k++) out[q + k] = cv.buf[p + k] * light + gl * 255 + n;
      out[q + 3] = 255;
    }
  }
  return { width: W, height: H, data: out, lcdRect: { x: lx0 / W, y: ly0 / H, w: LW / W, h: LH / H } };
}
