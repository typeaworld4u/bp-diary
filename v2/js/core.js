/** 公共工具：中英文、日期显示、图标、偏好、点击事件表 */
import { lang, locale } from '../../js/i18n.js';
import { dateKey, addDays, slotTime } from '../../js/meds.js';
import { fmtTime } from '../../js/bp.js';

export const VERSION = '2.0.0';
export const L = (zh, en) => (lang === 'zh' ? zh : en);
export const $ = (s, root = document) => root.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** 备份文件里的数值不一定可信，显示前确认是数字 */
export const num = (v, d = '–') => (Number.isFinite(v) ? v : d);
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 与旧版共用 localStorage 前缀；两版含义不同的项加 v2. */
export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('bp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bp.' + k, JSON.stringify(v)); } catch {} },
};

// --- 日期 ---
const f = (t, o) => new Intl.DateTimeFormat(locale(), o).format(new Date(t));
export const hm = fmtTime;
export const Fmt = {
  md: (t) => f(t, new Date(t).getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }),
  wk: (t) => f(t, { weekday: 'short' }),
  w1: (t) => f(t, { weekday: 'narrow' }),
  month: (t) => f(t, { year: 'numeric', month: 'long' }),
  short: (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; },
  mdt: (t) => `${Fmt.md(t)} ${hm(t)}`,
  day(key, now) {
    const today = dateKey(now);
    return key === today ? L('今天', 'Today') : key === addDays(today, -1) ? L('昨天', 'Yesterday') : Fmt.md(slotTime(key));
  },
  /** 今早 07:42 / 昨晚 20:05 / 12月23日 07:40 */
  relative(t, now) {
    const h = new Date(t).getHours(), key = dateKey(t), today = dateKey(now), isToday = key === today;
    if (lang === 'zh' && (isToday || key === addDays(today, -1))) {
      const part = h < 5 ? '凌晨' : h < 11 ? '早' : h < 13 ? '中午' : h < 18 ? '下午' : '晚';
      return `${part.length === 1 ? (isToday ? '今' : '昨') : isToday ? '今天' : '昨天'}${part} ${hm(t)}`;
    }
    return `${Fmt.day(key, now)} ${hm(t)}`;
  },
  duration(min) {
    const h = Math.floor(min / 60), m = min % 60;
    if (!h) return L(`${m} 分钟`, `${m} min`);
    return m ? L(`${h} 小时 ${m} 分`, `${h} h ${m} min`) : L(`${h} 小时`, `${h} h`);
  },
};

// --- 图标（24×24 描边） ---
const ICONS = {
  calendar: '<rect x="3.5" y="4.5" width="17" height="16" rx="3.5"/><path d="M3.5 9.5h17M8 13.2h.01M12 13.2h.01M16 13.2h.01M8 16.7h.01M12 16.7h.01"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  bars: '<g fill="currentColor" stroke="none"><rect x="3.5" y="12.5" width="4.6" height="7.5" rx="1.4"/><rect x="9.7" y="8.5" width="4.6" height="11.5" rx="1.4"/><rect x="15.9" y="4" width="4.6" height="16" rx="1.4"/></g>',
  camera: '<path d="M4.5 7.5h2.6l1.5-2.2a1 1 0 0 1 .8-.4h5.2a1 1 0 0 1 .8.4l1.5 2.2h2.6A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5z"/><circle cx="12" cy="13.2" r="3.6"/>',
  sliders: '<path d="M4 7h9.5M18.5 7H20M4 17h1.5M10.5 17H20M4 12h3.5M12.5 12H20"/><circle cx="16" cy="7" r="2.1"/><circle cx="10" cy="12" r="2.1"/><circle cx="8" cy="17" r="2.1"/>',
  right: '<path d="M9 5l7 7-7 7"/>', left: '<path d="M15 5l-7 7 7 7"/>',
  check: '<path d="M5 12.8l4.6 4.7L19 7"/>',
  skip: '<path d="M6 6.2v11.6L15.5 12zM18.5 6v12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  pencil: '<path d="M4 20l.9-4.2L16.2 4.5a1.8 1.8 0 0 1 2.6 0l.7.7a1.8 1.8 0 0 1 0 2.6L8.2 19.1z"/><path d="M14.3 6.4l3.3 3.3"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 11.5a1.5 1.5 0 0 0 1.5 1.5h6.4a1.5 1.5 0 0 0 1.5-1.5L17.5 7M10 11v5M14 11v5"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18.5" cy="12" r="1.8"/></g>',
  photo: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.7" cy="9.8" r="1.7"/><path d="M21 15.5l-4.6-4.6-8.2 8.2"/>',
  rotate: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.8 3.8v4.4h-4.4"/>',
  crop: '<path d="M7 2.8V17h14.2M2.8 7H17v14.2"/>',
  light: '<path d="M8 3h8v3.4l-2 3V20a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V9.400l-2-3zM8 6.200h8M12 12v2.5"/>',
  warn: '<path fill="currentColor" d="M12 4.200l8.6 15H3.400z"/><path stroke="var(--bg)" d="M12 10v4M12 16.700v.01"/>',
  ok: '<circle cx="12" cy="12" r="9" fill="currentColor"/><path stroke="var(--surface)" d="M8 12.400l2.7 2.700L16 9.5"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
};
export const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

// --- 点击：data-act="名字"，处理函数用 on() 登记 ---
const acts = {};
export const on = (o) => Object.assign(acts, o);
export function listen() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled) acts[el.dataset.act]?.(el, e);
  });
  // 双击不放大，双指缩放保留
  document.addEventListener('dblclick', (e) => e.preventDefault());
}

// --- 小组件 ---
export const chev = icon('right', 'chev');
export const more = (text, act, data = '') => `<button class="more" data-act="${act}" ${data}>${esc(text)}${chev}</button>`;
export const head = (title, right = '') => `<div class="head"><h2>${esc(title)}</h2>${right}</div>`;
export const group = (title, rows) => `<section class="group">${title ? `<h2>${esc(title)}</h2>` : ''}<div class="rows">${rows}</div></section>`;
/** 一行设置：有 act 时可点 */
export function row(title, { value = '', sub = '', act = '', data = '', cls = '' } = {}) {
  const inner = `<span class="rt"><span>${esc(title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${value ? `<span class="rv">${esc(value)}</span>` : ''}${act && !cls ? chev : ''}`;
  return act ? `<button class="row ${cls}" data-act="${act}" ${data}>${inner}</button>` : `<div class="row ${cls}">${inner}</div>`;
}
export const toggle = (title, sub, name, checked) => `<label class="row"><span class="rt"><span>${esc(title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span><input class="switch" type="checkbox" role="switch" data-toggle="${name}" ${checked ? 'checked' : ''}></label>`;
export const segmented = (label, options, value, act) => `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, s]) => `<button role="radio" aria-checked="${v === value}" data-act="${act}" data-v="${v}">${esc(s)}</button>`).join('')}</div>`;
export const note = (kind, text) => `<p class="note ${kind}" ${kind === 'error' ? 'role="alert"' : ''}>${icon(kind === 'ok' ? 'ok' : 'warn')}<span>${esc(text)}</span></p>`;
export const foot = (text) => `<p class="foot">${esc(text)}</p>`;
