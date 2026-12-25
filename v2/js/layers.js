/**
 * 弹出页、对话框和提示。
 * 每打开一层就往浏览器历史里压一条，手势返回 / 安卓返回键先关掉最上面一层，而不是离开页面。
 */
import { $, L, esc, icon, on } from './core.js';

const stack = [];
export const depth = () => stack.length;
const app = () => $('#app');

/**
 * @param {{ html: string, kind?: 'tall'|'full', label?: string, onClose?: Function, guard?: Function }} o
 *   guard：返回 true 表示拦下这次返回（例如还有照片没处理完）
 */
export function openLayer(o) {
  const el = document.createElement('div');
  el.className = `layer ${o.kind || ''}`;
  el.innerHTML = `<div class="scrim" ${o.kind === 'full' ? '' : 'data-act="layer-close"'}></div><section class="sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="${esc(o.label || '')}">${o.html}</section>`;
  const layer = { ...o, el, sheet: $('.sheet', el), from: document.activeElement };
  (stack.at(-1)?.el ?? app()).inert = true;
  document.body.append(el);
  document.documentElement.classList.add('locked');
  stack.push(layer);
  history.pushState({ ...history.state, l: stack.length }, '');
  if (o.kind !== 'full') dragToClose(layer);
  layer.sheet.focus({ preventScroll: true });
  return layer;
}

let waiting = null;
/** 关掉最上面 n 层，等动画开始、历史退完再继续 */
export function closeLayer(n = 1) {
  if (waiting) return waiting.promise;
  n = Math.min(n, stack.length);
  if (!n) return Promise.resolve();
  waiting = {}; waiting.promise = new Promise((r) => (waiting.done = r));
  history.go(-n);
  return waiting.promise;
}

function drop() {
  const { el, onClose, from } = stack.pop();
  (stack.at(-1)?.el ?? app()).inert = false;
  if (!stack.length) document.documentElement.classList.remove('locked');
  el.classList.add('out');
  el.inert = true;
  setTimeout(() => el.remove(), 260);
  onClose?.();
  if (from?.isConnected) from.focus({ preventScroll: true });
}

/** popstate 时调用；返回 true 表示这次返回只是关掉弹出页 */
export function syncLayers(want) {
  if (dialog) dialog(false);
  if (want >= stack.length) return false;
  const top = stack.at(-1);
  if (!waiting && top.guard?.()) { history.pushState({ ...history.state, l: stack.length }, ''); return true; }
  while (stack.length > want) drop();
  const w = waiting; waiting = null;
  w?.done();
  return true;
}

on({ 'layer-close': () => { if (!stack.at(-1)?.guard?.()) closeLayer(); } });

/** 按住顶部往下拖，关掉弹出页 */
function dragToClose({ sheet, el }) {
  let y0 = null, dy = 0, t0 = 0;
  sheet.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.sheet-top') || e.target.closest('button')) return;
    y0 = e.clientY; dy = 0; t0 = e.timeStamp;
    sheet.setPointerCapture(e.pointerId);
    sheet.style.transition = 'none';
  });
  sheet.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.clientY - y0);
    sheet.style.transform = `translateY(${dy}px)`;
  });
  const end = (e) => {
    if (y0 == null) return;
    y0 = null;
    sheet.style.transition = '';
    if (e.type === 'pointerup' && (dy > 130 || (dy > 30 && dy / (e.timeStamp - t0) > 0.6)) && !stack.at(-1)?.guard?.()) { el.style.setProperty('--from', `${dy}px`); closeLayer(); } else sheet.style.transform = '';
  };
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', end);
}

/** 弹出页统一外框：左上取消、标题、右上保存，底部可放主按钮 */
export function frame({ title, left = [L('取消', 'Cancel'), 'layer-close'], right = null, body, foot = '' }) {
  const b = (x, cls) => (x ? `<button class="bar-btn ${cls}" data-act="${x[1]}">${esc(x[0])}</button>` : '');
  return `<div class="sheet-top">${b(left, 'l')}<h1>${esc(title)}</h1>${b(right, 'r')}</div><div class="sheet-body">${body}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ''}`;
}

// --- 对话框（代替 alert / confirm） ---
let dialog = null;
export function ask({ title, text = '', ok = L('好', 'OK'), cancel = L('取消', 'Cancel'), danger = false }) {
  dialog?.(false);
  return new Promise((resolve) => {
    const el = document.createElement('div'), from = document.activeElement;
    el.className = 'alert';
    el.innerHTML = `<div class="alert-box" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<div>${cancel ? `<button data-v="0">${esc(cancel)}</button>` : ''}<button data-v="1" class="${danger ? 'danger' : 'strong'}">${esc(ok)}</button></div></div>`;
    const under = [app(), ...stack.map((l) => l.el)].map((x) => [x, x.inert]);
    under.forEach(([x]) => (x.inert = true));
    const done = (v) => {
      dialog = null;
      under.forEach(([x, was]) => (x.inert = was));
      document.removeEventListener('keydown', key);
      el.classList.add('out'); setTimeout(() => el.remove(), 180);
      if (from?.isConnected) from.focus({ preventScroll: true });
      resolve(v);
    };
    const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); done(false); } };
    dialog = done;
    document.addEventListener('keydown', key);
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) done(b.dataset.v === '1'); });
    document.body.append(el);
    $('button', el).focus({ preventScroll: true });
  });
}
export const notice = (title, text = '') => ask({ title, text, cancel: '' });

let timer;
export function say(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('show'), 2200);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length && !dialog && !stack.at(-1).guard?.()) closeLayer();
});

// 键盘弹出时把弹出页抬到键盘上方
const vv = window.visualViewport;
vv?.addEventListener('resize', () => {
  const kb = vv.scale > 1.01 ? 0 : Math.max(0, innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
});

export const spinner = `<span class="spin" role="progressbar"></span>`;
export { icon };
