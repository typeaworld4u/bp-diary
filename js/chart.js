/**
 * 轻量 SVG 折线图（无依赖）
 * - 2px 折线、8px 圆点带底色描边环、横向浅色网格
 * - 参考线（如家庭血压界值 135/85）
 * - 十字准线 + 悬浮提示，触屏按住滑动也可查看
 */
import { fmtDateTime, fmtMonthDay } from './bp.js';
import { t } from './i18n.js';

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

/**
 * @param {HTMLElement} host
 * @param {{
 *   data: Array<{time:number}>,
 *   series: Array<{key:string, label:string, color:string}>,
 *   refs?: Array<{value:number, label:string}>,
 *   unit: string, height?: number, step?: number,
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
  const H = opt.height || 220;
  const m = { l: 34, r: opt.refs?.length ? 30 : 12, t: 12, b: 26 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;

  const vals = data.flatMap((d) => opt.series.map((s) => d[s.key]).filter((v) => v != null));
  (opt.refs || []).forEach((r) => vals.push(r.value));
  const step = opt.step || 20;
  const yMin = Math.floor((Math.min(...vals) - 5) / step) * step;
  const yMax = Math.ceil((Math.max(...vals) + 5) / step) * step;
  let t0 = data[0].time, t1 = data[data.length - 1].time;
  if (t1 - t0 < 3600e3) { t0 -= 12 * 3600e3; t1 += 12 * 3600e3; }
  const pad = (t1 - t0) * 0.03;
  t0 -= pad; t1 += pad;
  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * iw;
  const Y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin)) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': t('chart.aria', { names: opt.series.map((s) => s.label).join(' / ') }) }, host);

  // 网格与 y 轴刻度
  for (const v of niceTicks(yMin, yMax, step)) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v === yMin ? 'grid base' : 'grid' }, svg);
    const t = el('text', { x: m.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg);
    t.textContent = v;
  }
  // x 轴日期刻度
  const days = (t1 - t0) / 86400e3;
  const nTicks = Math.min(5, Math.max(2, Math.floor(iw / 70)));
  for (let i = 0; i < nTicks; i++) {
    const t = t0 + ((i + 0.5) / nTicks) * (t1 - t0);
    const d = new Date(t);
    const label = days < 2 ? `${d.getHours()}:00` : fmtMonthDay(t);
    const tx = el('text', { x: X(t), y: H - 6, class: 'tick', 'text-anchor': 'middle' }, svg);
    tx.textContent = label;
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
      `<div class="tip-unit">${opt.unit}</div>`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const left = (x / W) * box.width;
    tip.style.left = `${Math.min(box.width - tw - 4, Math.max(4, left + 12 + tw > box.width ? left - tw - 12 : left + 12))}px`;
    tip.style.top = '8px';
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
