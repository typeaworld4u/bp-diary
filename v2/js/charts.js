/** 图表（SVG）。与 iOS 版同一套画法：横轴是真实时间，红色只表示达到或超过 135/85，蓝色只表示用药 */
import { dateKey, addDays, slotTime } from '../../js/meds.js';
import { L, Fmt, hm, esc } from './core.js';
import { over } from './data.js';

const DAY = 86400e3;
const dist = (a, b) => Math.round((slotTime(b) - slotTime(a)) / DAY); // 四舍五入，避开夏令时
export function makeSpan(first, last) {
  const start = slotTime(first), end = slotTime(addDays(last, 1)), days = Math.max(1, dist(first, last) + 1);
  return { first, days, start, end, week: days <= 7, frac: (t) => (t - start) / (end - start), keys: () => Array.from({ length: days }, (_, i) => addDays(first, i)) };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const max = (a, d) => a.reduce((x, y) => Math.max(x, y), d);
const min = (a, d) => a.reduce((x, y) => Math.min(x, y), d);
const n1 = (v) => Math.round(v * 100) / 100;

/** 画笔：攒出一段 SVG */
class G {
  s = '';
  text(str, x, y, { size = 13, weight = 400, color = 'sub', at = 'middle', halo = false } = {}) {
    this.s += `<text x="${n1(x)}" y="${n1(y)}" dy=".35em" font-size="${size}" font-weight="${weight}" fill="var(--${color})" text-anchor="${at}"${halo ? ' class="halo"' : ''}>${esc(str)}</text>`;
  }
  line(x1, y1, x2, y2, color, w = 1, { dash = '', op = 1 } = {}) {
    this.s += `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" stroke="var(--${color})" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}${op < 1 ? ` opacity="${op}"` : ''}/>`;
  }
  dot(x, y, r, color, ring = 0) {
    if (ring) this.s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r + ring}" fill="var(--surface)"/>`;
    this.s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="var(--${color})"/>`;
  }
  /** 未记录：空心圆 */
  hollow(x, y, r) { this.s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="var(--surface)" stroke="var(--med)" stroke-width="1.6"/>`; }
  pill(x, top, w, h, color) { this.s += `<rect x="${n1(x)}" y="${n1(top)}" width="${n1(w)}" height="${n1(Math.max(h, w))}" rx="${n1(w / 2)}" fill="var(--${color})"/>`; }
  path(pts, color, w) { if (pts.length) this.s += `<path d="M${pts.map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}" fill="none" stroke="var(--${color})" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`; }
  /** 横轴日期：一周内每天一个数字，更长时取几个日期 */
  dates(span, X, y, today) {
    if (span.week) for (const k of span.keys()) {
      const on = k === today;
      this.text(+k.slice(8), (X(slotTime(k)) + X(slotTime(addDays(k, 1)))) / 2, y, { weight: on ? 700 : 400, color: on ? 'ink' : 'sub' });
    } else for (let i = 0; i < 5; i++) {
      const d = slotTime(addDays(span.first, Math.floor(((i + 0.5) / 5) * span.days)));
      this.text(Fmt.short(d), X(d), y);
    }
  }
  /** 服药轨道：一周内画圆点，更长时画细竖条；太密时不画未记录 */
  lane(d, X, y) {
    const w = d.span.week;
    if (d.showsMissing) for (const s of d.missing) this.hollow(X(s.planTime), y, w ? 4 : 2.4);
    for (const t of d.taken) { if (w) this.dot(X(t.time), y, 4.6, 'med'); else this.pill(X(t.time) - 1, y - 5, 2, 10, 'med'); }
  }
  svg(w, h, label) { return `<svg viewBox="0 0 ${n1(w)} ${h}" width="${n1(w)}" height="${h}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${this.s}</svg>`; }
}

/** 首页和详情里的竖条：60–170，标出 135 和 85 */
export function gauge(sys, dia) {
  const g = new G(), H = 244, y = (v) => ((170 - clamp(v, 60, 170)) / 110) * H;
  g.pill(17, 0, 28, H, 'track');
  g.pill(17, Math.min(y(sys), H - 28), 28, y(dia) - y(sys), sys >= 135 || dia >= 85 ? 'red' : 'acc');
  for (const v of [135, 85]) { g.line(0, y(v), 62, y(v), 'sub', 1.2, { dash: '2 4' }); g.text(v, 96, y(v), { at: 'end' }); }
  return `<div class="gauge">${g.svg(96, H)}</div>`;
}

/** 列表里的横条：60–160 */
export function hbar(sys, dia) {
  const x = (v) => clamp(v, 60, 160) - 60;
  return `<span class="hbar" aria-hidden="true"><i class="${sys >= 135 || dia >= 85 ? 'over' : ''}" style="left:min(${x(dia)}%, 100% - 12px);width:max(12px, ${Math.max(0, x(sys) - x(dia))}%)"></i><u style="left:25%"></u><u style="left:75%"></u></span>`;
}

/** 首页近 7 天：压力条 + 每天平均脉搏 + 服药圆点（不写具体时间） */
export function weekChart(w, { records, slots, today, now }) {
  const g = new G(), keys = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)), PH = 120, right = w - 35, cw = right / 7;
  const hi = max(records.map((r) => r.sys + 6), 150), lo = min(records.map((r) => r.dia - 6), 70), y = (v) => 4 + ((hi - v) / (hi - lo)) * (PH - 4);
  for (const v of [135, 85]) { g.line(0, y(v), right, y(v), 'sub', 1, { dash: '2 4' }); g.text(v, w, y(v), { size: 12, at: 'end' }); }
  g.line(0, PH + 30, w, PH + 30, 'line'); g.line(0, PH + 59, w, PH + 59, 'line');
  g.text(L('脉搏', 'Pulse'), w, PH + 44, { size: 12, at: 'end' }); g.text(L('服药', 'Meds'), w, PH + 75, { size: 12, at: 'end' });
  keys.forEach((k, i) => {
    const cx = cw * (i + 0.5), rs = records.filter((r) => dateKey(r.time) === k).sort((a, b) => a.time - b.time), n = rs.length, on = k === today;
    const step = Math.min(14, (cw - 2) / Math.max(1, n)), bw = Math.max(1.5, Math.min(10, step - 2));
    rs.forEach((r, j) => g.pill(cx + (j - (n - 1) / 2) * step - bw / 2, y(r.sys), bw, y(r.dia) - y(r.sys), over(r) ? 'red' : 'acc'));
    g.text(on ? L('今', 'Now') : Fmt.w1(slotTime(k)), cx, PH + 15, { weight: on ? 700 : 400, color: on ? 'ink' : 'sub' });
    const ps = rs.map((r) => r.pulse).filter(Boolean);
    if (ps.length) g.text(Math.round(ps.reduce((a, b) => a + b, 0) / ps.length), cx, PH + 44, { size: 15, weight: 600, color: 'ink' });
    const ds = slots[k].filter((s) => s.rec?.status === 'taken' || (!s.rec && s.planTime <= now)), m = ds.length, s = Math.min(16, (cw - 17) / Math.max(1, m - 1)), r = Math.min(5, s / 2 - 0.5);
    ds.forEach((d, j) => { const x = cx + (j - (m - 1) / 2) * s; if (d.rec) g.dot(x, PH + 75, r, 'med'); else g.hollow(x, PH + 75, r - 0.7); });
  });
  const c = records.filter(over).length;
  return g.svg(w, 208, L(`近 7 天血压范围、每天平均脉搏和服药打卡，${c} 次达到或超过 135/85`, `Last 7 days: BP ranges, daily average pulse and doses. ${c} at or above 135/85`));
}

const ML = 32, MR = 35;
/** 折线图：两条折线、渐变面积、135/85 参考线、下方按真实时刻的服药轨道 */
export function bpLine(w, d, selected, mini = false) {
  const rs = d.records, span = d.span, h = mini ? 130 : 292, g = new G(), id = mini ? 'm' : 'b';
  const vals = rs.flatMap((r) => [r.sys, r.dia]), lo = Math.floor((min(vals, 85) - 5) / 20) * 20, hi = Math.ceil((max(vals, 135) + 5) / 20) * 20;
  const ml = mini ? 0 : ML, mr = mini ? 0 : MR, pw = w - ml - mr, ph = mini ? h : h - 54, top = 6, right = w - mr, lane = ph + 14;
  const X = (t) => ml + clamp(span.frac(t), 0, 1) * pw, Y = (v) => top + ((hi - v) / (hi - lo)) * (ph - top - 2);
  if (!mini) {
    for (let v = lo; v <= hi; v += 20) { g.line(ml, Y(v), right, Y(v), 'line'); g.text(v, ml - 7, Y(v), { at: 'end' }); }
    if (span.week) for (const t of d.taken) g.line(X(t.time), top, X(t.time), lane, 'med', 1.2, { op: 0.32 });
  }
  const series = [['sys', 'btn', 135], ['dia', 'dia', 85]], pts = (k) => rs.map((r) => [X(r.time), Y(r[k])]);
  if (rs.length > 1) for (const [k, color] of series) {
    g.s += `<linearGradient id="g-${id}-${k}" x1="0" y1="${top}" x2="0" y2="${ph}" gradientUnits="userSpaceOnUse"><stop stop-color="var(--${color})" stop-opacity=".2"/><stop offset="1" stop-color="var(--${color})" stop-opacity="0"/></linearGradient><path d="M${pts(k).map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}V${ph}H${n1(X(rs[0].time))}Z" fill="url(#g-${id}-${k})"/>`;
  }
  for (const v of [135, 85]) { g.line(ml, Y(v), right, Y(v), 'sub', 1.2, { dash: '2 4' }); if (!mini) g.text(v, w, Y(v), { weight: 600, at: 'end' }); }
  const sel = mini ? null : rs.find((r) => r.id === selected), many = rs.length > 40;
  if (sel) g.line(X(sel.time), top, X(sel.time), ph, 'ink', 1.4);
  for (const [k, color, limit] of series) {
    g.path(pts(k), color, mini ? 2 : 2.4);
    for (const r of rs) {
      const on = r === sel;
      if (many && !on && r[k] < limit) continue;
      g.dot(X(r.time), Y(r[k]), on ? 6 : mini || many ? 2.6 : 4, r[k] >= limit ? 'red' : color, on ? 2 : many ? 0.8 : 1.4);
    }
  }
  if (mini) return g.svg(w, h);
  // 折线名称：第一个点左边有空就写在它旁边，否则写在线的上下方
  if (rs.length) {
    const x = X(rs[0].time), side = x - ml > 72, o = { weight: 600, color: 'ink', at: side ? 'end' : 'start', halo: true }, tx = side ? x - 12 : ml + 6, f3 = rs.slice(0, 3);
    g.text(L('收缩压', 'Systolic'), tx, side ? Y(rs[0].sys) : Math.max(top + 8, Y(max(f3.map((r) => r.sys), 0)) - 20), o);
    g.text(L('舒张压', 'Diastolic'), tx, side ? Y(rs[0].dia) : Math.min(ph - 8, Y(min(f3.map((r) => r.dia), 999)) + 20), o);
  }
  g.line(ml, lane, right, lane, 'line');
  g.text(L('服药', 'Meds'), w, lane, { size: 12, at: 'end' });
  g.lane(d, X, lane);
  g.dates(span, X, ph + 40, d.today);
  const c = rs.filter(over).length;
  return g.svg(w, h, L(`收缩压和舒张压折线图，共 ${rs.length} 次，${c} 次达到或超过 135/85`, `Systolic and diastolic line chart, ${rs.length} readings, ${c} at or above 135/85`));
}
export const bpX = (d, w) => (r) => ML + d.span.frac(r.time) * (w - ML - MR);

/** 压力条每列合并几天；0 表示每次测量一根 */
export const perColumn = (days) => (days <= 7 ? 0 : Math.max(1, Math.ceil(days / 45)));
export function bpBars(w, d, mini = false) {
  const rs = d.records, span = d.span, per = perColumn(span.days), h = mini ? 130 : 286, g = new G(), ph = mini ? h : h - 60, right = mini ? w : w - 35;
  const hi = max(rs.map((r) => r.sys + 6), 150), lo = min(rs.map((r) => r.dia - 6), 65), Y = (v) => 6 + ((hi - v) / (hi - lo)) * (ph - 6), X = (t) => span.frac(t) * right;
  for (const v of [135, 85]) { g.line(0, Y(v), right, Y(v), 'sub', 1.1, { dash: '2 4' }); if (!mini) g.text(v, w, Y(v), { at: 'end' }); }
  const size = Math.max(1, per), cw = (right / span.days) * size, cols = new Map();
  for (const r of rs) { const c = Math.floor(dist(span.first, dateKey(r.time)) / size); cols.set(c, [...(cols.get(c) || []), r]); }
  for (const [c, list] of cols) {
    const cx = cw * (c + 0.5), n = list.length;
    if (!per) {
      const step = Math.min(18, (cw - 2) / n), bw = Math.max(1.5, Math.min(mini ? 8 : 12, step - 2));
      list.forEach((r, j) => g.pill(cx + (j - (n - 1) / 2) * step - bw / 2, Y(r.sys), bw, Y(r.dia) - Y(r.sys), over(r) ? 'red' : 'acc'));
    } else {
      const bw = Math.min(8, cw * 0.7), s = max(list.map((r) => r.sys), 0), b = min(list.map((r) => r.dia), 999);
      g.pill(cx - bw / 2, Y(s), bw, Y(b) - Y(s), list.some(over) ? 'red' : 'acc');
    }
  }
  if (mini) return g.svg(w, h);
  g.dates(span, X, ph + 18, d.today);
  g.line(0, ph + 32, right, ph + 32, 'line');
  g.text(L('服药', 'Meds'), w, ph + 47, { size: 12, at: 'end' });
  g.lane(d, X, ph + 47);
  const c = rs.filter(over).length;
  return g.svg(w, h, L(`血压范围图，共 ${rs.length} 次，${c} 次达到或超过 135/85`, `BP range chart, ${rs.length} readings, ${c} at or above 135/85`));
}

/** 脉搏曲线与服药时间在同一条真实时间轴上 */
export function pulseChart(w, d, selected) {
  const rs = d.records.filter((r) => r.pulse), ps = rs.map((r) => r.pulse), span = d.span, base = 140, g = new G(), right = w - 35;
  const plans = [...new Set([...d.taken, ...d.missing].map((x) => x.plan))].sort(), rows = span.week ? Math.min(4, plans.length) : 0;
  const lo = min(ps, 999) - 2, hi = Math.max(lo + 8, max(ps, 0) + 1), X = (t) => clamp(span.frac(t), 0, 1) * right, Y = (v) => 22 + ((hi - v) / (hi - lo)) * 98;
  if (span.week) for (let i = 1; i < span.days; i++) g.line((right / span.days) * i, 6, (right / span.days) * i, base, 'line');
  else for (const v of [lo + 2, hi - 1]) { g.line(0, Y(v), right, Y(v), 'line'); g.text(v, w, Y(v), { size: 12, at: 'end' }); }
  if (d.taken.length <= 60) for (const t of d.taken) g.line(X(t.time), 6, X(t.time), base, 'med', span.week ? 1.8 : 1, { op: 0.55 });
  g.line(0, base, right, base, 'line');
  g.lane(d, X, base);
  const pts = rs.map((r) => [X(r.time), Y(r.pulse)]);
  g.path(pts, 'pulse', 2.4);
  rs.forEach((r, i) => {
    const [x, y] = pts[i], on = r.id === selected;
    if (on) g.s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="9" fill="var(--surface)" stroke="var(--pulse)" stroke-width="2"/>`;
    if (rs.length <= 40 || on) g.dot(x, y, 4.4, 'pulse', 1.4);
  });
  // 数字：波谷写在下方，其余写在上方；太挤时只写选中的
  let last = -Infinity;
  pts.forEach(([x, y], i) => {
    const on = rs[i].id === selected, low = i > 0 && i < pts.length - 1 && 2 * ps[i] < ps[i - 1] + ps[i + 1];
    if (!on && (!span.week || rs.length > 16 || (x - last < 14 && !low))) return;
    g.text(ps[i], clamp(x, 9, right - 4), y + (low ? (on ? 20 : 16) : on ? -20 : -16), { size: 14, weight: 600, color: 'ink', halo: true });
    last = x;
  });
  g.dates(span, X, base + 21, d.today);
  g.text(L('日期', 'Date'), w, base + 21, { size: 12, at: 'end' });
  if (rows) {
    g.text(L('服药', 'Meds'), w, base + 42 + (rows - 1) * 9.5, { size: 12, at: 'end' });
    span.keys().forEach((k, i) => plans.slice(0, rows).forEach((plan, j) => {
      const y = base + 42 + j * 19, x = (right / span.days) * (i + 0.5), hit = (s) => s.date === k && s.plan === plan, t = d.taken.find(hit);
      if (t) g.text(hm(t.time), x, y, { size: 12, weight: 600, color: 'medInk' }); else if (d.missing.some(hit)) g.text(L('未记', '–'), x, y, { size: 12 });
    }));
  }
  return g.svg(w, base + 34 + rows * 19, L(`脉搏曲线与服药时间，脉搏 ${min(ps, 999)} 到 ${max(ps, 0)} 次每分，竖线为每次实际服药`, `Pulse and dose times. Pulse ${min(ps, 999)} to ${max(ps, 0)} bpm; vertical lines mark doses`));
}
export const pulseX = (d, w) => (r) => d.span.frac(r.time) * (w - 35);

/** 某个计划时间每天实际晚了多少分钟 */
export function delayChart(w, p, d) {
  const mins = p.late.map((x) => x.minutes), top = max(mins, 35), bottom = min(mins, 0), span = d.span, g = new G(), right = w - 34, month = span.days <= 31;
  const tick = [30, 60, 120, 240, 480, 960].filter((v) => v <= top).at(-1) ?? 30, X = (k) => ((dist(span.first, k) + 0.5) / span.days) * right, Y = (m) => 24 + ((top - m) / (top - bottom)) * 46;
  g.line(0, Y(tick), right, Y(tick), 'line'); g.line(0, Y(0), right, Y(0), 'sub', 1.1);
  g.text(tick < 60 ? `+${tick}` : L(`+${tick / 60}时`, `+${tick / 60}h`), w, Y(tick), { size: 12, at: 'end' }); g.text(L('准时', 'Plan'), w, Y(0), { size: 12, at: 'end' });
  if (month) for (const s of d.missing) if (s.plan === p.plan) g.hollow(X(s.date), Y(0), span.week ? 4.6 : 3);
  // 同一时间有几种药时，同一天会有几个点：从上往下写时间，挨得太近的不写
  const labelled = new Map();
  for (const { dose, minutes } of [...p.late].sort((a, b) => b.minutes - a.minutes)) {
    const x = X(dose.date), y = Y(minutes);
    if (month) g.line(x, Y(0), x, Y(minutes), 'med', span.week ? 2 : 1.2);
    g.dot(x, Y(minutes), span.week ? 5.5 : month ? 3.4 : 2.2, 'med');
    if (span.week && !(y - labelled.get(dose.date) < 30)) { g.text(hm(dose.time), x, y - 14, { size: 12, weight: 600, color: 'medInk', halo: true }); labelled.set(dose.date, y); }
  }
  g.dates(span, (t) => clamp(span.frac(t), 0, 1) * right, 90);
  return g.svg(w, 100, L(`计划 ${p.plan} 的实际服药时间，平均 ${p.averageAt}`, `Actual times for the ${p.plan} dose, average ${p.averageAt}`));
}

// --- 放到页面上 ---
const drawings = new Map();
/** 占位元素：mount() 之后按实际宽度画，宽度变了会重画 */
export function chart(key, height, draw) {
  drawings.set(key, draw);
  return `<div class="chart" data-chart="${key}" style="min-height:${height}px"></div>`;
}
const paint = (el) => { const w = el.clientWidth, draw = drawings.get(el.dataset.chart); if (w && draw) { el.innerHTML = draw(w); el.dataset.w = w; } };
const ro = new ResizeObserver((list) => { for (const { target } of list) { if (!target.isConnected) ro.unobserve(target); else if (+target.dataset.w !== target.clientWidth) paint(target); } });
export const repaint = (root, key) => { const el = root.querySelector(`[data-chart="${key}"]`); if (el) paint(el); };
export function mount(root) { root.querySelectorAll('[data-chart]').forEach((el) => { paint(el); ro.observe(el); }); }

/** 图上点一下或左右滑动，选中最近的一次测量；上下滑动仍然滚动页面 */
export function pickable(el, records, xOf, getSel, choose) {
  let down = null;
  const at = (e) => {
    const box = el.getBoundingClientRect(), px = e.clientX - box.left, x = xOf(box.width);
    let best = null, bd = Infinity;
    for (const r of records) { const dd = Math.abs(x(r) - px); if (dd < bd) { bd = dd; best = r; } }
    if (best && best.id !== getSel()) choose(best.id);
  };
  el.addEventListener('pointerdown', (e) => { down = e.clientX; });
  el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' ? e.buttons : down != null && Math.abs(e.clientX - down) > 6) at(e); });
  el.addEventListener('pointerup', (e) => { at(e); down = null; });
  el.addEventListener('pointercancel', () => (down = null));
  el.tabIndex = 0;
  el.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const r = records[records.findIndex((x) => x.id === getSel()) + step];
    if (r) choose(r.id);
  });
}

/** 首次打开时的血压计插图 */
export function monitor() {
  const on = { 1: 'bc', 6: 'afgedc', 7: 'abc', 8: 'abcdefg' };
  const digit = (ch, x, y, h) => {
    const w = h * 0.54, t = h * 0.13, g = t * 0.18, m = h / 2;
    const hz = (yy) => [[g + t / 2, yy], [t + g, yy - t / 2], [w - t - g, yy - t / 2], [w - g - t / 2, yy], [w - t - g, yy + t / 2], [t + g, yy + t / 2]];
    const vt = (xx, a, b) => [[xx, a + g], [xx + t / 2, a + g + t / 2], [xx + t / 2, b - g - t / 2], [xx, b - g], [xx - t / 2, b - g - t / 2], [xx - t / 2, a + g + t / 2]];
    const s = { a: hz(t / 2), g: hz(m), d: hz(h - t / 2), f: vt(t / 2, t / 2, m), b: vt(w - t / 2, t / 2, m), e: vt(t / 2, m, h - t / 2), c: vt(w - t / 2, m, h - t / 2) };
    return [...on[ch]].map((k) => `<polygon points="${s[k].map(([a, b]) => `${n1(x + a + (h - b) * 0.07)},${n1(y + b)}`).join(' ')}"/>`).join('');
  };
  const box = (x, y, w, h, r, c) => `<rect x="${270 * x}" y="${340 * y}" width="${270 * w}" height="${340 * h}" rx="${r}" fill="${c}"/>`;
  const lx = 45.9, ly = 49.3, lw = 178.2, lh = 180.2, right = lx + lw * 0.95;
  const digits = [['118', 0.06, 0.29], ['76', 0.41, 0.29], ['68', 0.75, 0.19]].map(([s, y, k]) => [...s].map((c, i) => digit(c, right - lh * k * 0.7 * (s.length - i), ly + lh * y, lh * k)).join('')).join('');
  const names = [['SYS', 0.06], ['DIA', 0.41], ['PUL', 0.75]].map(([s, y]) => `<text x="${lx + lw * 0.06}" y="${ly + lh * y + 11}" font-size="10.7" font-weight="600" fill="#4a5445">${s}</text>`).join('');
  return `<svg class="monitor" viewBox="16 17 238 306" aria-hidden="true">${box(0.06, 0.05, 0.88, 0.9, 27, '#e4e6e8')}${box(0.13, 0.12, 0.74, 0.58, 13.5, '#4f6067')}${box(0.17, 0.145, 0.66, 0.53, 9, '#bfc8b4')}${box(0.18, 0.805, 0.14, 0.04, 6.8, '#b4b9bf')}${box(0.68, 0.805, 0.14, 0.04, 6.8, '#b4b9bf')}${box(0.42, 0.775, 0.16, 0.1, 17, '#4b5563')}<g fill="#20261f">${digits}</g>${names}</svg>`;
}
