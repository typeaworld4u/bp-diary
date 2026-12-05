/**
 * 血压计七段数码管读数识别引擎
 * ------------------------------------------------------------
 * 纯 JavaScript 实现，无任何依赖，可在浏览器和 Node 中运行，完全本地离线。
 *
 * 输入: { width, height, data }  —— 浏览器 ImageData 或同结构对象 (RGBA)
 * 输出: { ok, sys, dia, pulse, confidence: {sys, dia, pulse}, score, debug }
 *
 * 处理流程:
 *   1. 灰度化 + 缩放到工作尺寸，按若干候选区域裁剪（全图 / 中心区域 / 用户框选）
 *   2. 自适应阈值二值化（同时尝试“深色字/浅色底”与“亮字/暗底(背光屏)”两种极性）
 *   3. 去除噪点与边框等大块连通域
 *   4. 估计数码管斜体角度并做剪切校正
 *   5. 按多种“数字高度”假设做形态学膨胀，把同一数字的各段笔画合并成一个块
 *   6. 对每个数字块采样 a~g 七段的点亮情况，匹配 0~9
 *   7. 把相邻数字合并成数值，按位置/大小/医学合理性分配为 收缩压/舒张压/脉搏
 *   8. 在所有候选（区域 × 极性 × 尺度）中取得分最高的结果
 */

// 七段编码，顺序 a b c d e f g
//    aaa
//   f   b
//    ggg
//   e   c
//    ddd
const PATTERNS = [
  [0, [1, 1, 1, 1, 1, 1, 0]],
  [1, [0, 1, 1, 0, 0, 0, 0]],
  [2, [1, 1, 0, 1, 1, 0, 1]],
  [3, [1, 1, 1, 1, 0, 0, 1]],
  [4, [0, 1, 1, 0, 0, 1, 1]],
  [5, [1, 0, 1, 1, 0, 1, 1]],
  [6, [1, 0, 1, 1, 1, 1, 1]],
  [6, [0, 0, 1, 1, 1, 1, 1]],
  [7, [1, 1, 1, 0, 0, 0, 0]],
  [7, [1, 1, 1, 0, 0, 1, 0]],
  [8, [1, 1, 1, 1, 1, 1, 1]],
  [9, [1, 1, 1, 1, 0, 1, 1]],
  [9, [1, 1, 1, 0, 0, 1, 1]],
];

// 各段在数字外接框内的采样区域 [x0, x1, y0, y1]（相对比例）
const SEG_BOXES = [
  [0.3, 0.7, 0.0, 0.15], // a
  [0.7, 1.0, 0.19, 0.39], // b
  [0.7, 1.0, 0.61, 0.81], // c
  [0.3, 0.7, 0.85, 1.0], // d
  [0.0, 0.3, 0.61, 0.81], // e
  [0.0, 0.3, 0.19, 0.39], // f
  [0.3, 0.7, 0.43, 0.57], // g
];

/** 未指定区域时自动尝试的裁剪区域（相对坐标） */
export const DEFAULT_REGIONS = [
  { x: 0, y: 0, w: 1, h: 1 },
  { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  { x: 0.2, y: 0.15, w: 0.6, h: 0.6 },
  { x: 0.15, y: 0.05, w: 0.7, h: 0.55 },
];

const WORK_SIDE = 560; // 识别工作分辨率（长边像素）
const DIGIT_SCALES = [0.06, 0.09, 0.13, 0.19, 0.27, 0.38]; // 数字高度假设（相对区域短边）
const DIL_X = 0.035, DIL_Y = 0.05; // 合并同一数字各笔段的膨胀量（相对字高）
const HULL_INSET = 5; // 屏幕内部区域向内收缩的像素，去掉紧贴边框的残线
const SCREEN_SCALES = [0.09, 0.13, 0.19, 0.27, 0.38]; // 已裁到屏幕时，数字不会太小

export const LIMITS = {
  sys: [60, 260],
  dia: [30, 160],
  pulse: [30, 200],
};

/**
 * 识别血压计读数
 * @param {{width:number,height:number,data:Uint8ClampedArray}} img
 * @param {{rect?: {x:number,y:number,w:number,h:number}, debug?: boolean}} [opts]
 */
export function recognize(img, opts = {}) {
  const t0 = now();
  const base = toGray(img, 1400);
  const regions = opts.rect ? [opts.rect] : DEFAULT_REGIONS;
  // 先按正向识别；若不可靠，再尝试把（裁剪后的）图像旋转 90°/270°/180°
  // （横拍照片的屏幕可能是侧着或倒着的）
  const rotations = opts.rotations ?? [0, 1, 3, 2];
  // 先定位液晶屏（与旋转无关），只在屏幕内部识别；找不到或识别不可靠时再用默认区域
  const screens = opts.rect ? [] : findScreens(base);
  // “强结果”：收缩压/舒张压可信且找到了脉搏。倒置的七段数字常常也能读成合法数字，
  // 但倒过来后最小的脉搏行跑到了最上方，找不到脉搏 —— 因此只有强结果才提前停止。
  const strong = (b) => {
    const f = finalize(b);
    return f.ok && f.pulse != null && f.confidence.pulse >= 0.6 && Math.min(f.confidence.sys, f.confidence.dia) >= 0.8;
  };
  // 时间预算（毫秒）：超过 budget 且已有可用结果就停止；超过 maxTime 无论如何停止（手机上避免长时间卡住）
  const budget = opts.budget ?? 2500, maxTime = opts.maxTime ?? 8000;
  let best = null;
  const rotScore = new Map(); // 各角度在屏幕裁剪框上的最好得分，作为默认区域阶段的角度优先级
  const tryRect = (rect, q, screen) => {
    let reg = cropResample(base, rect, WORK_SIDE);
    if (!reg) return;
    if (q) reg = rotateGray(reg, q);
    const r = analyzeRegion(reg, !!opts.debug, screen ? SCREEN_SCALES : DIGIT_SCALES, strong);
    if (!r) return;
    if (screen) rotScore.set(q, Math.max(rotScore.get(q) ?? -Infinity, r.score));
    if (!best || r.score > best.score) {
      best = r;
      best.debug.rect = rect;
      best.debug.rotation = q * 90;
      best.debug.screen = screen;
    }
  };
  const done = () => {
    if (!best) return now() - t0 > maxTime;
    if (strong(best)) return true;
    const t = now() - t0;
    return t > maxTime || (t > budget && finalize(best).ok);
  };
  search: {
    // 第一阶段：屏幕裁剪框 × 各角度
    for (const q of rotations) {
      for (const rect of screens) { tryRect(rect, q, true); if (done()) break search; }
    }
    if (best && finalize(best).ok) break search;
    // 第二阶段：默认区域 × 各角度（按第一阶段得分排序：屏幕上读得最像样的角度先试）
    const order = [...rotations].sort((a, b) => (rotScore.get(b) ?? -Infinity) - (rotScore.get(a) ?? -Infinity));
    for (const q of order) {
      for (const rect of regions) { tryRect(rect, q, false); if (done()) break search; }
    }
  }
  const out = finalize(best);
  out.elapsed = Math.round(now() - t0);
  return out;
}

/**
 * 定位液晶屏：屏幕边框会围出一块“封闭的背景区域”（屏幕内部），数字是其中的前景。
 * 在全图上找这样的封闭区域，返回包含整块屏幕（含边框）的裁剪框，供后续高分辨率识别。
 */
function findScreens(base) {
  const reg = cropResample(base, { x: 0, y: 0, w: 1, h: 1 }, WORK_SIDE);
  if (!reg) return [];
  const { w, h } = reg;
  const g = boxBlur3(reg.gray, w, h);
  const ii = integrals(g, w, h);
  const found = [];
  for (const dark of [true, false]) {
    for (const div of [16, 30]) {
      const win = Math.max(9, Math.round(Math.min(w, h) / div)) | 1;
      const mask = sauvola(g, ii, w, h, win, 0.15, dark);
      for (const c of findInteriors(mask, w, h, 0.008)) found.push(c);
    }
  }
  found.sort((a, b) => b.area - a.area);
  const out = [];
  for (const f of found) {
    const r = { x0: f.x0 / w, y0: f.y0 / h, x1: (f.x1 + 1) / w, y1: (f.y1 + 1) / h };
    if (out.some((o) => iou(o, r) > 0.6)) continue;
    out.push(r);
    if (out.length >= 2) break;
  }
  // 向外扩 12%，保证裁剪框内包含完整边框（识别时会再次定位屏幕内部）
  return out.map((r) => {
    const mx = (r.x1 - r.x0) * 0.12, my = (r.y1 - r.y0) * 0.12;
    const x = Math.max(0, r.x0 - mx), y = Math.max(0, r.y0 - my);
    return { x, y, w: Math.min(1, r.x1 + mx) - x, h: Math.min(1, r.y1 + my) - y };
  });
}

function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const ua = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return ua > 0 ? inter / ua : 0;
}

/**
 * 找“被前景围住的背景区域”（屏幕内部）。只保留最内层的候选（屏幕内部会被机身轮廓再围一层）。
 * @returns {Array<{x0,y0,x1,y1,area,hull}>} 按面积降序
 */
function findInteriors(mask, w, h, minFrac) {
  const closed = dilate(mask, w, h, 1, 1); // 闭合边框上的细小缺口
  const bg = new Uint8Array(w * h);
  for (let i = 0; i < bg.length; i++) bg[i] = closed[i] ? 0 : 1;
  const { lab, count } = label(bg, w, h, true);
  if (!count) return [];
  const st = compStats(lab, count, w, h);
  const cands = [];
  for (let k = 1; k <= count; k++) {
    const x0 = st.x0[k], y0 = st.y0[k], x1 = st.x1[k], y1 = st.y1[k];
    if (x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) continue;
    if (st.area[k] < minFrac * w * h) continue;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const asp = bw / bh;
    if (asp < 0.35 || asp > 3) continue;
    const holes = 1 - st.area[k] / (bw * bh); // 外接框内非本区域的比例（数字、倾斜造成的角落）
    if (holes < 0.05 || holes > 0.7) continue;
    cands.push({ k, x0, y0, x1, y1, area: st.area[k] });
  }
  const inner = cands.filter((a) => !cands.some((b) => b !== a && b.x0 >= a.x0 && b.x1 <= a.x1 && b.y0 >= a.y0 && b.y1 <= a.y1));
  inner.sort((a, b) => b.area - a.area);
  return inner.slice(0, 2).map((c) => {
    const pts = [];
    for (let y = c.y0; y <= c.y1; y++) {
      let mn = -1, mx = -1;
      for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.k) { if (mn < 0) mn = x; mx = x; }
      if (mn >= 0) { pts.push([mn, y]); if (mx !== mn) pts.push([mx, y]); }
    }
    return { ...c, hull: convexHull(pts) };
  });
}

/** Andrew 单调链凸包 */
function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

/** 凸多边形填充为掩膜 */
/** 二值掩码向内收缩 r 像素（腐蚀） */
function shrinkMask(m, w, h, r) {
  if (r <= 0) return m;
  const inv = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const grown = dilate(inv, w, h, r, r);
  for (let i = 0; i < m.length; i++) inv[i] = grown[i] ? 0 : 1;
  return inv;
}

function fillConvex(poly, w, h) {
  const out = new Uint8Array(w * h);
  if (poly.length < 3) return out;
  let ymin = Infinity, ymax = -Infinity;
  for (const [, y] of poly) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
  for (let y = Math.max(0, Math.ceil(ymin)); y <= Math.min(h - 1, Math.floor(ymax)); y++) {
    let xa = Infinity, xb = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [px, py] = poly[i], [qx, qy] = poly[(i + 1) % poly.length];
      if ((y < Math.min(py, qy)) || (y > Math.max(py, qy))) continue;
      if (py === qy) { xa = Math.min(xa, px, qx); xb = Math.max(xb, px, qx); continue; }
      const x = px + ((y - py) * (qx - px)) / (qy - py);
      xa = Math.min(xa, x); xb = Math.max(xb, x);
    }
    for (let x = Math.max(0, Math.ceil(xa)); x <= Math.min(w - 1, Math.floor(xb)); x++) out[y * w + x] = 1;
  }
  return out;
}

/** 灰度与灰度平方的积分图 */
function integrals(g, w, h) {
  const W1 = w + 1;
  const I1 = new Float64Array(W1 * (h + 1)), I2 = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let r1 = 0, r2 = 0;
    for (let x = 0; x < w; x++) {
      const v = g[y * w + x];
      r1 += v; r2 += v * v;
      const o = (y + 1) * W1 + x + 1;
      I1[o] = I1[o - W1] + r1;
      I2[o] = I2[o - W1] + r2;
    }
  }
  return { I1, I2 };
}

/**
 * Sauvola 自适应二值化：T = m · (1 + k · (s / 128 − 1))
 * 局部对比度低（平坦区域）时阈值更严，能抑制液晶屏底色、未点亮笔段的残影。
 * dark=false 时检测亮色字（背光屏）。
 */
function sauvola(g, { I1, I2 }, w, h, win, k, dark) {
  const r = win >> 1, W1 = w + 1;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const a = (y1 + 1) * W1 + x1 + 1, b = y0 * W1 + x1 + 1, c = (y1 + 1) * W1 + x0, d = y0 * W1 + x0;
      const n = (y1 - y0 + 1) * (x1 - x0 + 1);
      const m = (I1[a] - I1[b] - I1[c] + I1[d]) / n;
      const s = Math.sqrt(Math.max(0, (I2[a] - I2[b] - I2[c] + I2[d]) / n - m * m));
      const v = g[y * w + x];
      if (dark) mask[y * w + x] = v < m * (1 + k * (s / 128 - 1)) ? 1 : 0;
      else mask[y * w + x] = 255 - v < (255 - m) * (1 + k * (s / 128 - 1)) ? 1 : 0;
    }
  }
  return mask;
}

/** 灰度图顺时针旋转 q × 90° */
function rotateGray({ gray, w, h }, q) {
  const nw = q % 2 ? h : w, nh = q % 2 ? w : h;
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx, ny;
      if (q === 1) { nx = h - 1 - y; ny = x; }
      else if (q === 2) { nx = w - 1 - x; ny = h - 1 - y; }
      else { nx = y; ny = w - 1 - x; }
      out[ny * nw + nx] = gray[y * w + x];
    }
  }
  return { gray: out, w: nw, h: nh };
}

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// ---------------------------------------------------------------------------
// 基础图像处理
// ---------------------------------------------------------------------------

/** RGBA → 灰度，同时按面积平均缩小到长边不超过 maxSide */
function toGray(img, maxSide) {
  const W = img.width, H = img.height, src = img.data;
  const scale = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const gray = new Float32Array(w * h);
  const sx = W / w, sy = H / h;
  for (let y = 0; y < h; y++) {
    const ys = Math.floor(y * sy), ye = Math.min(H, Math.max(ys + 1, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const xs = Math.floor(x * sx), xe = Math.min(W, Math.max(xs + 1, Math.floor((x + 1) * sx)));
      let s = 0;
      for (let yy = ys; yy < ye; yy++) {
        let p = (yy * W + xs) * 4;
        for (let xx = xs; xx < xe; xx++, p += 4) s += 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
      }
      gray[y * w + x] = s / ((ye - ys) * (xe - xs));
    }
  }
  return { gray, w, h };
}

/** 从灰度图中裁剪相对区域并重采样到长边 maxSide */
function cropResample(base, rect, maxSide) {
  const { gray, w: W, h: H } = base;
  const cx0 = Math.max(0, Math.floor(rect.x * W));
  const cy0 = Math.max(0, Math.floor(rect.y * H));
  const cx1 = Math.min(W, Math.ceil((rect.x + rect.w) * W));
  const cy1 = Math.min(H, Math.ceil((rect.y + rect.h) * H));
  const CW = cx1 - cx0, CH = cy1 - cy0;
  if (CW < 16 || CH < 16) return null;
  const scale = Math.min(2.5, maxSide / Math.max(CW, CH));
  const w = Math.max(1, Math.round(CW * scale)), h = Math.max(1, Math.round(CH * scale));
  const out = new Float32Array(w * h);
  const sx = CW / w, sy = CH / h;
  if (scale <= 1) {
    // 面积平均缩小
    for (let y = 0; y < h; y++) {
      const ys = cy0 + Math.floor(y * sy), ye = Math.min(cy1, Math.max(ys + 1, cy0 + Math.floor((y + 1) * sy)));
      for (let x = 0; x < w; x++) {
        const xs = cx0 + Math.floor(x * sx), xe = Math.min(cx1, Math.max(xs + 1, cx0 + Math.floor((x + 1) * sx)));
        let s = 0;
        for (let yy = ys; yy < ye; yy++) {
          const row = yy * W;
          for (let xx = xs; xx < xe; xx++) s += gray[row + xx];
        }
        out[y * w + x] = s / ((ye - ys) * (xe - xs));
      }
    }
  } else {
    // 双线性放大
    for (let y = 0; y < h; y++) {
      const fy = Math.min(CH - 1, Math.max(0, (y + 0.5) * sy - 0.5));
      const y0 = Math.floor(fy), y1 = Math.min(CH - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(CW - 1, Math.max(0, (x + 0.5) * sx - 0.5));
        const x0 = Math.floor(fx), x1 = Math.min(CW - 1, x0 + 1), tx = fx - x0;
        const a = gray[(cy0 + y0) * W + cx0 + x0], b = gray[(cy0 + y0) * W + cx0 + x1];
        const c = gray[(cy0 + y1) * W + cx0 + x0], d = gray[(cy0 + y1) * W + cx0 + x1];
        out[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    }
  }
  return { gray: out, w, h };
}

function boxBlur3(g, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - 1), yb = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - 1), xb = Math.min(w - 1, x + 1);
      let s = 0, n = 0;
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) { s += g[yy * w + xx]; n++; }
      out[y * w + x] = s / n;
    }
  }
  return out;
}

function percentiles(g, pLo, pHi) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, g[i] | 0))]++;
  const n = g.length;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= pLo * n) { lo = v; break; } }
  acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= pHi * n) { hi = v; break; } }
  return [lo, hi];
}

/** 积分图求局部均值 */
function localMean(g, w, h, win) {
  const r = win >> 1, W1 = w + 1;
  const I = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + row;
    }
  }
  const m = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const s = I[(y1 + 1) * W1 + x1 + 1] - I[y0 * W1 + x1 + 1] - I[(y1 + 1) * W1 + x0] + I[y0 * W1 + x0];
      m[y * w + x] = s / ((y1 - y0 + 1) * (x1 - x0 + 1));
    }
  }
  return m;
}

/** 连通域标记（两遍扫描 + 并查集），默认 8 连通，conn4=true 时 4 连通 */
function label(mask, w, h, conn4 = false) {
  const n = w * h;
  const lab = new Int32Array(n);
  const parent = new Int32Array((n >> 1) + 4);
  let next = 1;
  const find = (a) => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; }
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let l = 0;
      if (x > 0 && lab[i - 1]) l = lab[i - 1];
      if (y > 0) {
        const up = i - w;
        if (!conn4 && x > 0 && lab[up - 1]) { if (l) union(l, lab[up - 1]); else l = lab[up - 1]; }
        if (lab[up]) { if (l) union(l, lab[up]); else l = lab[up]; }
        if (!conn4 && x < w - 1 && lab[up + 1]) { if (l) union(l, lab[up + 1]); else l = lab[up + 1]; }
      }
      if (!l) { parent[next] = next; l = next++; }
      lab[i] = l;
    }
  }
  const remap = new Int32Array(next);
  let count = 0;
  for (let k = 1; k < next; k++) {
    const r = find(k);
    remap[k] = r === k ? ++count : remap[r];
  }
  for (let i = 0; i < n; i++) if (lab[i]) lab[i] = remap[lab[i]];
  return { lab, count };
}

/** 统计每个连通域的外接框和面积；若给定 src，只统计 src 中为前景的像素 */
function compStats(lab, count, w, h, src) {
  const x0 = new Int32Array(count + 1).fill(1 << 30), y0 = new Int32Array(count + 1).fill(1 << 30);
  const x1 = new Int32Array(count + 1).fill(-1), y1 = new Int32Array(count + 1).fill(-1);
  const area = new Int32Array(count + 1);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const L = lab[i];
      if (!L || (src && !src[i])) continue;
      area[L]++;
      if (x < x0[L]) x0[L] = x;
      if (x > x1[L]) x1[L] = x;
      if (y < y0[L]) y0[L] = y;
      if (y > y1[L]) y1[L] = y;
    }
  }
  return { x0, y0, x1, y1, area };
}

/** 去除小噪点、贴边的大块（屏幕边框、机身边缘等） */
function cleanMask(mask, w, h) {
  const { lab, count } = label(mask, w, h);
  if (!count) return null;
  const st = compStats(lab, count, w, h);
  const keep = new Uint8Array(count + 1);
  const minArea = Math.max(6, w * h * 0.00004);
  let kept = 0;
  for (let k = 1; k <= count; k++) {
    const bw = st.x1[k] - st.x0[k] + 1, bh = st.y1[k] - st.y0[k] + 1;
    let ok = st.area[k] >= minArea && bw < 0.6 * w && bh < 0.6 * h;
    const touches = st.x0[k] === 0 || st.y0[k] === 0 || st.x1[k] === w - 1 || st.y1[k] === h - 1;
    if (touches && (bw > 0.25 * w || bh > 0.25 * h)) ok = false;
    if (ok) { keep[k] = 1; kept++; }
  }
  if (!kept) return null;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) if (lab[i] && keep[lab[i]]) out[i] = 1;
  return out;
}

/** 估计斜体角度：寻找使列投影最“尖锐”的剪切系数 */
function estimateShear(mask, w, h) {
  let count = 0;
  for (let i = 0; i < mask.length; i++) count += mask[i];
  if (count < 30) return 0;
  const step = Math.max(1, Math.floor(count / 8000));
  const xs = [], ys = [];
  let k = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] && k++ % step === 0) { xs.push(x); ys.push(y - h / 2); }
    }
  }
  const off = Math.ceil(0.4 * h) + 2, len = w + 2 * off;
  const hist = new Float32Array(len);
  const scoreOf = (s) => {
    hist.fill(0);
    for (let i = 0; i < xs.length; i++) hist[Math.round(xs[i] + s * ys[i]) + off]++;
    let sc = 0;
    for (let j = 0; j < len; j++) sc += hist[j] * hist[j];
    return sc;
  };
  let best = 0, bestScore = scoreOf(0) * 1.01; // 轻微偏向不剪切
  for (let i = -14; i <= 14; i++) {
    if (i === 0) continue;
    const s = i * 0.025;
    const sc = scoreOf(s);
    if (sc > bestScore) { bestScore = sc; best = s; }
  }
  return best;
}

function applyShear(mask, w, h, s) {
  if (s === 0) return { mask, w, h };
  const off = Math.ceil((Math.abs(s) * h) / 2) + 1, w2 = w + 2 * off;
  const out = new Uint8Array(w2 * h);
  for (let y = 0; y < h; y++) {
    const dx = Math.round(s * (y - h / 2)) + off;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) out[y * w2 + x + dx] = 1;
  }
  return { mask: out, w: w2, h };
}

/** 矩形结构元膨胀（可分离，滑动窗口计数） */
function dilate(mask, w, h, rx, ry) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let cnt = 0;
    for (let x = 0; x < rx && x < w; x++) cnt += mask[row + x];
    for (let x = 0; x < w; x++) {
      const add = x + rx; if (add < w) cnt += mask[row + add];
      const rem = x - rx - 1; if (rem >= 0) cnt -= mask[row + rem];
      tmp[row + x] = cnt > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let cnt = 0;
    for (let y = 0; y < ry && y < h; y++) cnt += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const add = y + ry; if (add < h) cnt += tmp[add * w + x];
      const rem = y - ry - 1; if (rem >= 0) cnt -= tmp[rem * w + x];
      out[y * w + x] = cnt > 0 ? 1 : 0;
    }
  }
  return out;
}

function regionFill(mask, w, x0, x1, y0, y1) {
  const xa = Math.floor(x0), xb = Math.max(xa + 1, Math.ceil(x1));
  const ya = Math.floor(y0), yb = Math.max(ya + 1, Math.ceil(y1));
  let s = 0, n = 0;
  for (let y = ya; y < yb; y++) {
    const row = y * w;
    for (let x = xa; x < xb; x++) { s += mask[row + x]; n++; }
  }
  return n ? s / n : 0;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------------------
// 数字分类与组合
// ---------------------------------------------------------------------------

function classify(b, mask, w) {
  const bw = b.w, bh = b.h;
  const aspect = bw / bh;
  if (aspect < 0.36) {
    // 窄条：只可能是 “1”（七段中 b、c 两段）
    const top = regionFill(mask, w, b.x0, b.x1 + 1, b.y0, b.y0 + bh * 0.45);
    const bot = regionFill(mask, w, b.x0, b.x1 + 1, b.y0 + bh * 0.55, b.y1 + 1);
    const cost = (1 - clamp01((top - 0.15) / 0.35)) + (1 - clamp01((bot - 0.15) / 0.35));
    return { digit: 1, cost, conf: clamp01(1 - cost / 1.5), segs: null };
  }
  const on = SEG_BOXES.map(([x0, x1, y0, y1]) =>
    clamp01((regionFill(mask, w, b.x0 + x0 * bw, b.x0 + x1 * bw, b.y0 + y0 * bh, b.y0 + y1 * bh) - 0.12) / 0.3)
  );
  const costs = new Array(10).fill(Infinity);
  for (const [d, pat] of PATTERNS) {
    let c = 0;
    for (let k = 0; k < 7; k++) c += Math.abs(on[k] - pat[k]);
    if (c < costs[d]) costs[d] = c;
  }
  let digit = 0;
  for (let d = 1; d < 10; d++) if (costs[d] < costs[digit]) digit = d;
  const sorted = [...costs].sort((a, b) => a - b);
  const margin = sorted[1] - sorted[0];
  const cost = costs[digit];
  const conf = clamp01(1 - cost / 2.5) * clamp01(0.4 + margin / 1.5);
  return { digit, cost, conf, segs: on };
}

function groupDigits(blobs, mask, maskW) {
  blobs.sort((a, b) => a.x0 - b.x0);
  const n = blobs.length;
  const parent = blobs.map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let i = 0; i < n; i++) {
    const a = blobs[i];
    let bestJ = -1, bestGap = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const b = blobs[j];
      if (b.x0 <= a.x0) continue;
      const hr = Math.min(a.h, b.h) / Math.max(a.h, b.h);
      if (hr < 0.72) continue;
      const ov = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ov < 0.7 * Math.min(a.h, b.h)) continue;
      const H = Math.max(a.h, b.h);
      const gap = b.x0 - a.x1;
      // “1” 只占数位右侧，它左边的空隙几乎是一整个数字宽
      const maxGap = (b.w / b.h < 0.36 ? 1.35 : 0.75) * H;
      if (gap < -0.15 * H || gap > maxGap) continue;
      if (gap < bestGap) { bestGap = gap; bestJ = j; }
    }
    if (bestJ >= 0) parent[find(bestJ)] = find(i);
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(blobs[i]);
  }
  const nums = [];
  for (let digits of groups.values()) {
    const maxH = Math.max(...digits.map((d) => d.h));
    // “4”“7”“1”等缺少顶/底段的数字外接框更矮，阈值不能太严
    digits = digits.filter((d) => d.h >= 0.68 * maxH).sort((a, b) => a.x0 - b.x0);
    if (!digits.length) continue;
    // 用整组共同的上下边界重新分类，避免缺段数字的采样位置偏移
    const tall = digits.filter((d) => d.h >= 0.88 * maxH);
    const gy0 = Math.min(...tall.map((d) => d.y0)), gy1 = Math.max(...tall.map((d) => d.y1));
    for (const d of digits) {
      if (d.w / d.h < 0.36 || (d.y0 === gy0 && d.y1 === gy1)) continue;
      const nb = { x0: d.x0, x1: d.x1, y0: gy0, y1: gy1, w: d.w, h: gy1 - gy0 + 1 };
      const c = classify(nb, mask, maskW);
      if (c.conf >= d.conf) Object.assign(d, c);
    }
    // 三位数的百位只能是 1（或 2）：斜体没校正时 “1” 的外接框变宽，会被按七段采样读成 2/7 等。
    // 百位明显比后两位窄时按 “1” 重新判断
    if (digits.length === 3 && digits[0].digit !== 1) {
      const d0 = digits[0], ow = (digits[1].w + digits[2].w) / 2;
      if (d0.w < 0.62 * ow && d0.h >= 0.88 * maxH) {
        const top = regionFill(mask, maskW, d0.x0, d0.x1 + 1, d0.y0, d0.y0 + d0.h * 0.45);
        const bot = regionFill(mask, maskW, d0.x0, d0.x1 + 1, d0.y0 + d0.h * 0.55, d0.y1 + 1);
        const cost = (1 - clamp01((top - 0.15) / 0.35)) + (1 - clamp01((bot - 0.15) / 0.35));
        const conf = clamp01(1 - cost / 1.5);
        if (conf >= 0.5) Object.assign(d0, { digit: 1, cost, conf: Math.min(conf, 0.85), segs: null });
      }
    }
    const str = digits.map((d) => d.digit).join('');
    const x0 = Math.min(...digits.map((d) => d.x0)), x1 = Math.max(...digits.map((d) => d.x1));
    const y0 = Math.min(...digits.map((d) => d.y0)), y1 = Math.max(...digits.map((d) => d.y1));
    const hs = digits.map((d) => d.h).sort((a, b) => a - b);
    const confs = digits.map((d) => d.conf);
    const minC = Math.min(...confs), meanC = confs.reduce((a, b) => a + b, 0) / confs.length;
    const len = digits.length;
    nums.push({
      digits, str, len,
      value: parseInt(str, 10),
      leadOk: len === 3 ? digits[0].digit === 1 || digits[0].digit === 2 : len === 2 ? digits[0].digit !== 0 : false,
      x0, x1, y0, y1,
      h: hs[hs.length >> 1],
      cy: (y0 + y1) / 2,
      conf: 0.5 * minC + 0.5 * meanC,
    });
  }
  return nums;
}

function inRange(v, [lo, hi]) {
  return v >= lo && v <= hi;
}

const overlaps = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

/**
 * @param nums      当前尺度下的数值候选（用于收缩压/舒张压）
 * @param pulsePool 所有尺度下的数值候选（脉搏字体更小，可能在别的尺度下才被正确分割）
 * @param blobPool  所有尺度下的数字块，用来识别“只分割出上半截”的脉搏
 */
function assign(nums, pulsePool = nums, blobPool = []) {
  const valid = (n) => n.len >= 2 && n.len <= 3 && n.leadOk;
  const cand = nums.filter(valid);
  const pcand = pulsePool.filter(valid);
  let best = null;
  for (const S of cand) {
    for (const Dn of cand) {
      if (S === Dn) continue;
      if (Dn.cy <= S.cy + 0.6 * S.h) continue; // 舒张压在收缩压下方
      const hr = Math.min(S.h, Dn.h) / Math.max(S.h, Dn.h);
      if (hr < 0.7) continue;
      const xo = Math.min(S.x1, Dn.x1) - Math.max(S.x0, Dn.x0);
      if (xo < 0) continue; // 两行水平方向需重叠
      if (Dn.y0 - S.y1 > 1.2 * S.h) continue; // 两行不能相距太远
      const sv = S.value, dv = Dn.value;
      let plaus = 0;
      if (!inRange(sv, LIMITS.sys)) plaus -= 2;
      if (!inRange(dv, LIMITS.dia)) plaus -= 2;
      if (sv <= dv) plaus -= 2;
      else if (sv - dv < 10) plaus -= 0.7;
      if (sv - dv > 130) plaus -= 1;
      const align = Math.abs(S.x1 - Dn.x1) < 0.6 * S.h ? 0.3 : 0; // 数值通常右对齐

      // 脉搏：剩余数值中挑最合适的。脉搏在舒张压下方、与上两行右对齐；
      // 左下角的记忆编号、时钟，右侧的单位/图标都不在这一列里
      let P = null, pBest = -Infinity;
      const maxH = Math.max(S.h, Dn.h);
      const colR = Math.max(S.x1, Dn.x1);
      for (const p of pcand) {
        if (p === S || p === Dn || overlaps(p, S) || overlaps(p, Dn)) continue;
        if (!inRange(p.value, LIMITS.pulse)) continue;
        const ph = p.y1 - p.y0 + 1;
        if (ph > 1.15 * maxH || ph < 0.36 * S.h) continue;
        if (p.cy < Dn.cy + 0.5 * Dn.h) continue;
        if (p.y0 - Dn.y1 > 1.2 * Dn.h) continue;
        if (p.x1 > colR + 0.3 * S.h || p.x1 < colR - 0.8 * S.h) continue;
        // 脉搏字常比上两行淡，下半截笔段可能没分割出来，只剩上半截（如 “97” 读成 “77”）：
        // 别的尺度下若有同一位置、顶端对齐但高得多的数字块，这个候选只是残片
        const frag = blobPool.some((b) => b.h > 1.5 * ph && b.h <= 1.15 * maxH && b.y0 > Dn.y1 &&
          Math.abs(b.y0 - p.y0) < 0.25 * ph && b.x0 < p.x1 && b.x1 > p.x0);
        if (frag) continue;
        const s = p.conf + (p.cy > Dn.y0 ? 0.3 : 0) + 0.3 * (p.h / S.h);
        if (s > pBest) { pBest = s; P = p; }
      }
      const score =
        2.5 * (S.conf + Dn.conf) + 0.15 * (S.len + Dn.len) + plaus + align + (P ? 0.3 + 0.8 * P.conf : 0);
      if (!best || score > best.score) best = { score, S, D: Dn, P };
    }
  }
  return best;
}

/** 去掉比数字长得多的横/竖直线段（屏幕边缘阴影、机身轮廓等），它们会把数字粘在一起 */
function removeLongRuns(src, w, h, maxH, maxV) {
  const mask = src.slice();
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!src[y * w + x]) { x++; continue; }
      let e = x;
      while (e < w && src[y * w + e]) e++;
      if (e - x > maxH) mask.fill(0, y * w + x, y * w + e);
      x = e;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!src[y * w + x]) { y++; continue; }
      let e = y;
      while (e < h && src[e * w + x]) e++;
      if (e - y > maxV) for (let k = y; k < e; k++) mask[k * w + x] = 0;
      y = e;
    }
  }
  return mask;
}

/**
 * 数字框顶部/底部若并进了小字（如 “mmHg”），返回去掉它后的框；否则 null。
 * 按原始掩码的连通域判断：完全落在框内上/下 32% 的部件，若笔画明显比数字笔段细、或尺寸只有字母大小，视为文字。
 * 真正的笔段和数字一样粗，不会被误切。
 */
function trimCap(b, mask, w) {
  const bw = b.w, bh = b.h;
  const sub = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) sub[y * bw + x] = mask[(b.y0 + y) * w + b.x0 + x];
  const { lab, count } = label(sub, bw, bh);
  if (count < 2) return null;
  const st = compStats(lab, count, bw, bh, null);
  const capTop = Math.floor(0.32 * bh), capBot = Math.ceil(0.68 * bh);
  const side = (L) => (st.y1[L] <= capTop ? 1 : st.y0[L] >= capBot ? 2 : 0);
  // 笔画粗细 ≈ 面积 / 长边。小字的笔画明显比数字笔段细
  const thick = (L) => st.area[L] / Math.max(st.x1[L] - st.x0[L] + 1, st.y1[L] - st.y0[L] + 1);
  // 数字笔段粗细取主体中面积最大的部件（碎屑会拉低中位数）
  let big = 0;
  for (let L = 1; L <= count; L++) if (!side(L) && (!big || st.area[L] > st.area[big])) big = L;
  if (!big) return null;
  const stroke = thick(big);
  const texty = (sd) => {
    let n = 0;
    for (let L = 1; L <= count; L++) {
      if (side(L) !== sd || st.area[L] < 3) continue;
      const long = Math.max(st.x1[L] - st.x0[L] + 1, st.y1[L] - st.y0[L] + 1);
      // 既不细、也不小（笔段长边 ≥ 约 0.3 字高）：是笔段，不切
      if (thick(L) >= 0.6 * stroke && long >= 0.22 * bh) return false;
      n++;
    }
    return n > 0;
  };
  const cutTop = texty(1), cutBot = texty(2);
  if (!cutTop && !cutBot) return null;
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (let L = 1; L <= count; L++) {
    const sd = side(L);
    if ((sd === 1 && cutTop) || (sd === 2 && cutBot)) continue;
    if (st.x0[L] < x0) x0 = st.x0[L]; if (st.x1[L] > x1) x1 = st.x1[L];
    if (st.y0[L] < y0) y0 = st.y0[L]; if (st.y1[L] > y1) y1 = st.y1[L];
  }
  if (x1 < 0) return null;
  return { x0: b.x0 + x0, x1: b.x0 + x1, y0: b.y0 + y0, y1: b.y0 + y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function decode(sm, D) {
  const { w, h } = sm;
  const mask = removeLongRuns(sm.mask, w, h, Math.round(1.3 * D), Math.round(1.6 * D));
  const rx = Math.max(1, Math.round(DIL_X * D)), ry = Math.max(1, Math.round(DIL_Y * D));
  const dil = dilate(mask, w, h, rx, ry);
  const { lab, count } = label(dil, w, h);
  if (!count || count > 4000) return null;
  const st = compStats(lab, count, w, h, mask);
  const blobs = [];
  for (let L = 1; L <= count; L++) {
    if (!st.area[L]) continue;
    const bw = st.x1[L] - st.x0[L] + 1, bh = st.y1[L] - st.y0[L] + 1;
    if (bh < 10 || bh < 0.35 * D || bh > 1.6 * D) continue;
    const asp = bw / bh;
    if (asp > 0.95) continue;
    const fill = st.area[L] / (bw * bh);
    if (fill < 0.12 || fill > (asp < 0.36 ? 0.98 : 0.85)) continue;
    const b = { x0: st.x0[L], y0: st.y0[L], x1: st.x1[L], y1: st.y1[L], w: bw, h: bh, area: st.area[L] };
    Object.assign(b, classify(b, mask, w));
    // 紧贴数字上/下方的小字（如 “mmHg”）会被膨胀并进来，被当成多出的一段：试着切掉再分类
    const tb = trimCap(b, mask, w);
    if (tb && tb.h >= 0.35 * D) {
      const c2 = classify(tb, mask, w);
      if (c2.cost <= b.cost + 0.3) Object.assign(b, tb, c2);
    }
    blobs.push(b);
  }
  if (blobs.length < 2) return null;
  const nums = groupDigits(blobs, mask, w);
  return { blobs, nums, D };
}

const SAUVOLA_K = 0.12;

function analyzeRegion(reg, wantDebug, scales = DIGIT_SCALES, isStrong = null) {
  const { w, h } = reg;
  const g = boxBlur3(reg.gray, w, h);
  const [lo, hi] = percentiles(g, 0.02, 0.98);
  if (hi - lo < 20) return null;
  const ii = integrals(g, w, h);
  const minSide = Math.min(w, h);
  let best = null;
  for (const dark of [true, false]) {
    const runs = [];
    let lastWin = -1, prep = null;
    for (const s of scales) {
      const D = s * minSide;
      // 二值化窗口与数字大小相当：既不会把粗笔画掏空，也不会让屏幕边框变成粗环粘住数字
      const win = Math.max(9, Math.round(0.5 * D)) | 1;
      if (win !== lastWin) {
        lastWin = win;
        const mask = sauvola(g, ii, w, h, win, SAUVOLA_K, dark);
        // 找到屏幕内部时，只保留内部的像素（去掉边框、旁边的文字标签等）
        const interior = findInteriors(mask, w, h, 0.06)[0] || null;
        if (interior) {
          const fill = shrinkMask(fillConvex(interior.hull, w, h), w, h, HULL_INSET);
          for (let i = 0; i < mask.length; i++) mask[i] &= fill[i];
        }
        const cleaned = cleanMask(mask, w, h);
        if (!cleaned) { prep = null; continue; }
        const shear = estimateShear(cleaned, w, h);
        prep = { sm: applyShear(cleaned, w, h, shear), shear, interior: !!interior };
      }
      if (!prep) continue;
      const r = decode(prep.sm, D);
      if (r) runs.push({ ...r, prep });
    }
    const pool = runs.flatMap((r) => r.nums), blobPool = runs.flatMap((r) => r.blobs);
    for (const r of runs) {
      const a = assign(r.nums, pool, blobPool);
      if (a && (!best || a.score > best.score)) {
        best = { ...a, blobs: r.blobs };
        best.debug = { polarity: dark ? 'dark' : 'light', shear: r.prep.shear, D: Math.round(r.D), interior: r.prep.interior, regionW: w, regionH: h };
        if (wantDebug) Object.assign(best.debug, { mask: r.prep.sm.mask, maskW: r.prep.sm.w, maskH: r.prep.sm.h });
      }
    }
    if (best && !best.pulseChecked) refinePulse(reg, best);
    // 深色字已得到强结果时，跳过亮色字（背光屏）检测
    if (dark && best && isStrong && isStrong(best)) break;
  }
  return best;
}

const PULSE_FRACS = [0.45, 0.55, 0.65, 0.75, 0.9]; // 脉搏字高相对收缩压字高的假设
const PULSE_BAND_TOPS = [0.05, 0.25]; // 脉搏条带上沿：舒张压下边缘再往下（相对舒张压字高）
const PULSE_KS = [SAUVOLA_K, 0.05]; // 脉搏常更淡：两次识别都没读出脉搏时，再用更敏感的阈值试一次

/**
 * 脉搏二次识别：脉搏字小、常比上两行淡，整屏统一阈值时容易缺笔段。
 * 单独裁出舒张压下方、与上两行右对齐的一条区域，拉伸对比度后按脉搏字高重新二值化识别，
 * 再与第一次的结果核对：一致则提高置信度，不一致则标为“请核对”（置信度 ≤ 0.5）。
 * best 中的坐标都在剪切校正后的掩码坐标系里；reg 为未剪切的区域灰度图。
 */
function refinePulse(reg, best) {
  best.pulseChecked = true;
  const { S, D: Dn, P } = best;
  const s = best.debug.shear, dark = best.debug.polarity === 'dark';
  const { w, h } = reg;
  const shift = (sh, hh, y) => (sh === 0 ? 0 : Math.round(sh * (y - hh / 2)) + Math.ceil((Math.abs(sh) * hh) / 2) + 1);
  const toReg = (x, y) => x - shift(s, h, y);
  const colR = Math.max(S.x1, Dn.x1);
  const cands = [];
  // 条带上沿试两档：紧贴舒张压，或再往下一点（避开紧贴舒张压下方的 “mmHg” 等小字，它们会与脉搏粘连）
  for (const kk of PULSE_KS) for (const top of PULSE_BAND_TOPS) {
    if (kk !== PULSE_KS[0] && (P || cands.length)) break;
    const by0 = Math.max(0, Math.floor(Dn.y1 + top * Dn.h)), by1 = Math.min(h, Math.ceil(Dn.y1 + 1.35 * Dn.h));
    if (by1 - by0 < 0.36 * S.h) continue;
    const xa = colR - 2.2 * S.h, xb = colR + 0.4 * S.h;
    const bx0 = Math.max(0, Math.floor(Math.min(toReg(xa, by0), toReg(xa, by1))));
    const bx1 = Math.min(w, Math.ceil(Math.max(toReg(xb, by0), toReg(xb, by1))));
    if (bx1 - bx0 < 16) continue;
    const band = cropResample(reg, { x: bx0 / w, y: by0 / h, w: (bx1 - bx0) / w, h: (by1 - by0) / h }, 360);
    if (!band) continue;
    const bw = band.w, bh = band.h, k = bw / (bx1 - bx0);
    const g = boxBlur3(band.gray, bw, bh);
    const [lo, hi] = percentiles(g, 0.02, 0.98);
    if (hi - lo < 8) continue;
    for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, ((g[i] - lo) * 255) / (hi - lo)));
    const ii = integrals(g, bw, bh);
    const SH = S.h * k; // 收缩压字高（条带像素）
    const colRb = (toReg(colR, (by0 + by1) / 2) - bx0) * k + shift(s, bh, bh / 2);
    // 条带坐标 → 主掩码坐标（仅用于调试显示数字框）
    const back = (b) => {
      const dx = shift(s, bh, (b.y0 + b.y1) / 2);
      const yr0 = by0 + b.y0 / k, yr1 = by0 + b.y1 / k, dm = shift(s, h, (yr0 + yr1) / 2);
      return { ...b, x0: Math.round(bx0 + (b.x0 - dx) / k + dm), x1: Math.round(bx0 + (b.x1 - dx) / k + dm), y0: Math.round(yr0), y1: Math.round(yr1) };
    };
    for (const f of PULSE_FRACS) {
      const Dp = f * SH;
      const raw = sauvola(g, ii, bw, bh, Math.max(9, Math.round(0.5 * Dp)) | 1, kk, dark);
      // 脉搏常紧贴屏幕下沿/右沿：先去掉长直线，否则数字和边框连成一个贴边大块，被当成边框整体删掉
      const mask = removeLongRuns(raw, bw, bh, Math.round(1.3 * Dp), Math.round(1.6 * Dp));
      const cleaned = cleanMask(mask, bw, bh);
      if (!cleaned) continue;
      const r = decode(applyShear(cleaned, bw, bh, s), Dp);
      if (!r) continue;
      for (const p of r.nums) {
        if (!(p.len >= 2 && p.len <= 3 && p.leadOk) || !inRange(p.value, LIMITS.pulse)) continue;
        const ph = p.y1 - p.y0 + 1;
        if (ph < 0.36 * SH || ph > 1.15 * SH) continue;
        if (p.x1 > colRb + 0.3 * SH || p.x1 < colRb - 0.8 * SH) continue;
        if (r.blobs.some((b) => b.h > 1.5 * ph && Math.abs(b.y0 - p.y0) < 0.25 * ph && b.x0 < p.x1 && b.x1 > p.x0)) continue;
        cands.push({ ...back(p), value: p.value, len: p.len, conf: p.conf, digits: p.digits.map(back), view: `${top}/${f}/${kk}` });
      }
    }
  }
  if (!cands.length) return;
  cands.sort((a, b) => b.conf - a.conf);
  let c = cands[0];
  // 不同字高假设 / 条带位置下读出不同的可信数值：说明这一行本身就不清楚
  if (cands.some((o) => o.value !== c.value && o.conf >= 0.6)) c = { ...c, conf: Math.min(c.conf, 0.5) };
  // 第一次没读出脉搏、只靠二次识别“救”回来的：至少两个独立视图读出同一数值才算可信，
  // 否则很淡的 “3” 缺了中、下横段会被当成 “7”
  const support = new Set(cands.filter((o) => o.value === c.value && o.conf >= 0.6).map((o) => o.view)).size;
  if (!P && support < 2) c = { ...c, conf: Math.min(c.conf, 0.55) };
  // P 来自各尺度共享的候选池，不直接修改它
  if (!P) best.P = c;
  else if (P.value === c.value) best.P = { ...P, conf: Math.max(P.conf, c.conf) };
  else {
    const pick = c.conf > P.conf ? c : P;
    best.P = { ...pick, conf: Math.min(pick.conf, 0.5) };
  }
}

function fieldConf(num, ok) {
  if (!num) return 0;
  return Math.round(clamp01(num.conf) * (ok ? 1 : 0.4) * 100) / 100;
}

function finalize(best) {
  if (!best) {
    return { ok: false, sys: null, dia: null, pulse: null, confidence: { sys: 0, dia: 0, pulse: 0 }, score: 0, debug: null };
  }
  const { S, D, P } = best;
  const sys = S.value, dia = D.value, pulse = P ? P.value : null;
  const sysOk = inRange(sys, LIMITS.sys) && sys > dia;
  const diaOk = inRange(dia, LIMITS.dia) && sys > dia;
  const confidence = {
    sys: fieldConf(S, sysOk),
    dia: fieldConf(D, diaOk),
    pulse: fieldConf(P, true),
  };
  const roleOf = new Map();
  S.digits.forEach((d) => roleOf.set(d, 'sys'));
  D.digits.forEach((d) => roleOf.set(d, 'dia'));
  if (P) P.digits.forEach((d) => roleOf.set(d, 'pulse'));
  const allBlobs = new Set(best.blobs);
  if (P) P.digits.forEach((d) => allBlobs.add(d));
  const debug = {
    ...best.debug,
    boxes: [...allBlobs].map((b) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, digit: b.digit, conf: Math.round(b.conf * 100) / 100, role: roleOf.get(b) || null })),
  };
  return {
    ok: sysOk && diaOk && confidence.sys > 0.3 && confidence.dia > 0.3,
    sys, dia, pulse, confidence,
    score: Math.round(best.score * 100) / 100,
    debug,
  };
}

/** 仅供测试/调试使用的内部函数 */
export const _internals = { decode, removeLongRuns, findScreens, findInteriors, sauvola, integrals, fillConvex, toGray, cropResample, boxBlur3, percentiles, localMean, cleanMask, estimateShear, applyShear, dilate, label, compStats, rotateGray };
