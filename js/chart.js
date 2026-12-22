/**
 * 轻量 SVG 折线图（无依赖）
 * - 2px 折线、8px 圆点带底色描边环、横向浅色网格
 * - 参考线（如家庭血压界值 135/85）
 * - 十字准线 + 悬浮提示，触屏按住滑动也可查看
 */
import { fmtDateTime, fmtMonthDay } from './bp.js';
import { t } from './i18n.js';

const ML = 38, MR = 30; // 各图左右边距一致，日期轴才能上下对齐
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function niceTicks(min, max, step) {
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** 时间轴范围：两端各留 3%，数据太集中时至少一天 */
function timeDomain(t0, t1) {
  if (t1 - t0 < 3600e3) { t0 -= 12 * 3600e3; t1 += 12 * 3600e3; }
  const p = (t1 - t0) * 0.03;
  return [t0 - p, t1 + p];
}

function dateTicks(svg, t0, t1, iw, X, y) {
  const days = (t1 - t0) / 86400e3;
  const n = Math.min(5, Math.max(2, Math.floor(iw / 70)));
  for (let i = 0; i < n; i++) {
    const time = t0 + ((i + 0.5) / n) * (t1 - t0);
    const tx = el('text', { x: X(time), y, class: 'tick', 'text-anchor': 'middle' }, svg);
    tx.textContent = days < 2 ? `${new Date(time).getHours()}:00` : fmtMonthDay(time);
  }
}

function placeTip(tip, x, box, W) {
  tip.hidden = false;
  const tw = tip.offsetWidth;
  const left = (x / W) * box.width;
  tip.style.left = `${Math.min(box.width - tw - 4, Math.max(4, left + 12 + tw > box.width ? left - tw - 12 : left + 12))}px`;
  tip.style.top = '8px';
}

/**
 * @param {HTMLElement} host
 * @param {{
 *   data: Array<{time:number}>,
 *   series: Array<{key:string, label:string, color:string}>,
 *   refs?: Array<{value:number, label:string}>,
 *   unit: string, height?: number, step?: number,
 *   extent?: [number, number] 时间轴范围（与其他图对齐）,
 *   marks?: { label:string, color:string, times:number[], guides:boolean } 图下方的事件轨道（服药）,
 *   note?: (d) => string 悬浮提示里的附加说明,
 * }} opt
 */
export function lineChart(host, opt) {
  host.innerHTML = '';
  host.classList.add('chart');
  const data = opt.data.filter((d) => opt.series.some((s) => d[s.key] != null)).sort((a, b) => a.time - b.time);
  if (!data.length) {
    host.innerHTML = `<div class="chart-empty">${t('chart.empty')}</div>`;
    return;
  }
  const W = Math.max(280, host.clientWidth || 320);
  const lane = opt.marks ? 26 : 0;
  const H = (opt.height || 220) + lane;
  const m = { l: ML, r: MR, t: 12, b: 26 + lane };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;

  const vals = data.flatMap((d) => opt.series.map((s) => d[s.key]).filter((v) => v != null));
  (opt.refs || []).forEach((r) => vals.push(r.value));
  const step = opt.step || 20;
  const yMin = Math.floor((Math.min(...vals) - 5) / step) * step;
  const yMax = Math.ceil((Math.max(...vals) + 5) / step) * step;
  const [t0, t1] = timeDomain(...(opt.extent || [data[0].time, data[data.length - 1].time]));
  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * iw;
  const Y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin)) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': t('chart.aria', { names: opt.series.map((s) => s.label).join(' / ') }) }, host);

  // 网格与 y 轴刻度
  for (const v of niceTicks(yMin, yMax, step)) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v === yMin ? 'grid base' : 'grid' }, svg);
    const t = el('text', { x: m.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg);
    t.textContent = v;
  }
  dateTicks(svg, t0, t1, iw, X, H - 6);
  // 事件轨道：少时画圆点，密时画细竖条；短范围再加竖向引导线
  if (opt.marks) {
    const { times, color, label, guides } = opt.marks;
    const y = m.t + ih + 17;
    const lab = el('text', { x: m.l - 6, y: y + 4, class: 'ref-label lane', 'text-anchor': 'end' }, svg);
    lab.textContent = label;
    el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'grid base' }, svg);
    for (const time of times) {
      const x = X(time);
      if (guides) el('line', { x1: x, x2: x, y1: m.t, y2: y, stroke: color, class: 'guide' }, svg);
      if (times.length <= 40) el('circle', { cx: x, cy: y, r: 4, fill: color, class: 'dot' }, svg);
      else el('rect', { x: x - 1, y: y - 5, width: 2, height: 10, rx: 1, fill: color }, svg);
    }
  }
  // 参考线
  for (const r of opt.refs || []) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(r.value), y2: Y(r.value), class: 'ref' }, svg);
    const t = el('text', { x: W - m.r + 4, y: Y(r.value) + 4, class: 'ref-label', 'text-anchor': 'start' }, svg);
    t.textContent = r.label;
  }
  // 面积渐变 + 折线 + 点（面积图样式参考 BoardUI Area chart）
  const defs = el('defs', {}, svg);
  const uid = `g${Math.random().toString(36).slice(2, 8)}`;
  for (const [si, s] of opt.series.entries()) {
    const pts = data.filter((d) => d[s.key] != null);
    if (pts.length > 1) {
      const line = pts.map((d, i) => `${i ? 'L' : 'M'}${X(d.time).toFixed(1)},${Y(d[s.key]).toFixed(1)}`).join('');
      const gid = `${uid}-${si}`;
      const g = el('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      el('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': opt.series.length > 1 ? 0.16 : 0.22 }, g);
      el('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0 }, g);
      const base = Y(yMin).toFixed(1);
      el('path', { d: `${line}L${X(pts[pts.length - 1].time).toFixed(1)},${base}L${X(pts[0].time).toFixed(1)},${base}Z`, class: 'area', fill: `url(#${gid})` }, svg);
      el('path', { d: line, class: 'line', stroke: s.color }, svg);
    }
    if (pts.length <= 40) {
      for (const d of pts) el('circle', { cx: X(d.time), cy: Y(d[s.key]), r: 3, fill: s.color, class: 'dot' }, svg);
    }
  }

  // 悬浮层
  const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' }, svg);
  const hl = opt.series.map((s) => el('circle', { r: 5.5, fill: s.color, class: 'dot hl', visibility: 'hidden' }, svg));
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  host.appendChild(tip);
  const hit = el('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent' }, svg);

  const show = (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W;
    let best = data[0];
    for (const d of data) if (Math.abs(X(d.time) - px) < Math.abs(X(best.time) - px)) best = d;
    const x = X(best.time);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
    opt.series.forEach((s, i) => {
      const v = best[s.key];
      hl[i].setAttribute('visibility', v != null ? 'visible' : 'hidden');
      if (v != null) { hl[i].setAttribute('cx', x); hl[i].setAttribute('cy', Y(v)); }
    });
    tip.innerHTML = `<div class="tip-time">${fmtDateTime(best.time)}</div>` +
      opt.series.filter((s) => best[s.key] != null)
        .map((s) => `<div class="tip-row"><i style="background:${s.color}"></i>${s.label}<b>${best[s.key]}</b></div>`).join('') +
      `<div class="tip-unit">${opt.unit}</div>` + (opt.note?.(best) ? `<div class="tip-note">${esc(opt.note(best))}</div>` : '');
    placeTip(tip, x, box, W);
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    hl.forEach((h) => h.setAttribute('visibility', 'hidden'));
    tip.hidden = true;
  };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);
}

/**
 * 服药时间图：横轴日期，纵轴一天中的几点（上早下晚），虚线是计划时间。
 * 过了零点才吃的算在计划那天，画在 24 点以下。
 * @param {HTMLElement} host
 * @param {{ doses: Array, plans: string[], color: string, extent: [number, number], planLabel: string, takenLabel: string }} opt
 */
export function doseChart(host, opt) {
  host.innerHTML = '';
  host.classList.add('chart');
  const W = Math.max(280, host.clientWidth || 320), H = 190;
  const m = { l: ML, r: MR, t: 12, b: 26 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const hours = (at) => { const [h, mi] = at.split(':').map(Number); return h + mi / 60; };
  // 按钟面时间算小时，夏令时切换那天也不会偏
  const pts = opt.doses.map((d) => {
    const at = new Date(d.time), [y, mo, da] = d.date.split('-').map(Number);
    const off = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(y, mo - 1, da)) / 86400e3);
    return { d, h: off * 24 + at.getHours() + at.getMinutes() / 60 };
  });
  const all = [...pts.map((p) => p.h), ...opt.plans.map(hours)];
  const min = all.reduce((a, b) => Math.min(a, b)) - 0.75, max = all.reduce((a, b) => Math.max(a, b)) + 0.75;
  const step = max - min <= 5 ? 1 : max - min <= 10 ? 2 : max - min <= 20 ? 4 : 6;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const [t0, t1] = timeDomain(...opt.extent);
  const X = (time) => m.l + ((time - t0) / (t1 - t0)) * iw;
  const Y = (h) => m.t + ((h - lo) / (hi - lo)) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': t('trends.doseChart') }, host);
  for (let h = lo; h <= hi; h += step) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(h), y2: Y(h), class: h === hi ? 'grid base' : 'grid' }, svg);
    const tx = el('text', { x: m.l - 6, y: Y(h) + 4, class: 'tick', 'text-anchor': 'end' }, svg);
    tx.textContent = `${((h % 24) + 24) % 24}:00`;
  }
  dateTicks(svg, t0, t1, iw, X, H - 6);
  for (const at of opt.plans) el('line', { x1: m.l, x2: W - m.r, y1: Y(hours(at)), y2: Y(hours(at)), class: 'plan' }, svg);
  const r = pts.length > 90 ? 2.5 : 4;
  for (const p of pts) el('circle', { cx: X(p.d.time), cy: Y(p.h), r, fill: opt.color, class: 'dot' }, svg);

  const hl = el('circle', { r: 5.5, fill: opt.color, class: 'dot hl', visibility: 'hidden' }, svg);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  host.appendChild(tip);
  const hit = el('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent' }, svg);
  const show = (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W, py = ((ev.clientY - box.top) / box.height) * H;
    const dist = (p) => Math.hypot(X(p.d.time) - px, Y(p.h) - py);
    const best = pts.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    hl.setAttribute('cx', X(best.d.time)); hl.setAttribute('cy', Y(best.h)); hl.setAttribute('visibility', 'visible');
    tip.innerHTML = `<div class="tip-time">${esc([best.d.name, best.d.amount].filter(Boolean).join(' '))}</div>
      <div class="tip-row">${esc(opt.planLabel)}<b>${best.d.plan}</b></div>
      <div class="tip-row">${esc(opt.takenLabel)}<b>${fmtDateTime(best.d.time)}</b></div>`;
    placeTip(tip, X(best.d.time), box, W);
  };
  const hide = () => { hl.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);
}
