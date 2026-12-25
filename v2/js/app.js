/** 血压日记网页版 v2：启动、页面切换和页面上的操作 */
import { getLangPref, setLangPref, applyDocument } from '../../js/i18n.js';
import { L, $, icon, on, listen, prefs } from './core.js';
import { state, db, load, commit, isEmpty, exportBackup, exportCSV, exportLabels, restore } from './data.js';
import { syncLayers, depth, ask, say } from './layers.js';
import * as P from './pages.js';
import * as C from './charts.js';
import { openEntry, onSaved, refreshDay, refreshCalendar } from './forms.js';
import { openCapture, addFiles } from './capture.js';

const view = $('#view'), tabs = $('#tabs');
const TABS = { today: ['calendar', () => L('今天', 'Today')], records: ['list', () => L('记录', 'Records')], trends: ['bars', () => L('趋势', 'Trends')] };
const route = () => {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('r/')) return { name: 'detail', id: h.slice(2) };
  return { name: h === 'settings' || h in TABS ? h : 'today' };
};

// --- 渲染 ---
let shown = '', trend = null;
function render(motion = '') {
  const r = route(), now = Date.now(), first = isEmpty() && r.name !== 'settings';
  let html;
  if (first) html = P.welcome();
  else if (r.name === 'records') html = P.records(now);
  else if (r.name === 'trends') html = P.trends((trend = P.trendData(now)));
  else if (r.name === 'settings') html = P.settings();
  else if (r.name === 'detail') {
    const rec = state.records.find((x) => x.id === r.id);
    if (!rec) return goTab('today');
    html = P.detail(rec, now);
  } else html = P.today(now);
  document.documentElement.dataset.page = first ? 'welcome' : r.name;
  view.innerHTML = `<div class="page ${motion}">${html}</div>`;
  C.mount(view);
  if (r.name === 'trends' && !first) setupPick();
  const bar = !first && r.name in TABS;
  tabs.hidden = !bar;
  if (bar && shown !== r.name + getLangPref()) drawTabs(r.name);
  shown = bar ? r.name + getLangPref() : '';
}
function drawTabs(on) {
  tabs.setAttribute('aria-label', L('主导航', 'Main'));
  tabs.innerHTML = `<div class="tabs">${Object.entries(TABS).map(([k, [ic, label]]) => `<button data-act="tab" data-to="${k}" ${k === on ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label()}</span></button>`).join('')}</div><button class="shoot" data-act="camera" aria-label="${L('拍照识别', 'Scan monitor')}">${icon('camera')}</button>`;
}

/** 趋势图：点选一次测量，血压和脉搏两张图一起联动 */
function setupPick() {
  const groups = [['bp', trend.records, C.bpX, (r) => `${r.sys}/${r.dia}`], ['pulse', trend.records.filter((r) => r.pulse), C.pulseX, (r) => L(`${r.pulse} 次/分`, `${r.pulse} bpm`)]];
  const sync = (draw) => { for (const [k, rs, , text] of groups) {
    const box = $(`[data-pick="${k}"]`, view), r = box && rs.find((x) => x.id === P.picked(rs));
    if (r) { box.innerHTML = P.selection(r, text(r)); if (draw) C.repaint(view, k); }
  } };
  sync(false);
  for (const [k, rs, x] of groups) {
    const el = $(`[data-pick="${k}"]`, view) && $(`[data-chart="${k}"]`, view);
    if (el) C.pickable(el, rs, (w) => x(trend, w), () => P.picked(rs), (id) => { P.setPick(id); sync(true); });
  }
}

// --- 跳转 ---
const scrolls = new Map(), here = () => `${history.state?.d || 0}${location.hash}`;
function go(to) {
  scrolls.set(here(), scrollY);
  history.pushState({ d: (history.state?.d || 0) + 1, l: 0 }, '', `#${to}`);
  render('push'); scrollTo(0, 0);
}
function goTab(to) {
  history.replaceState({ d: 0, l: 0 }, '', `#${to}`);
  render(); scrollTo(0, 0);
}
const back = () => (history.state?.d ? history.back() : goTab('today'));
history.scrollRestoration = 'manual';
addEventListener('popstate', () => {
  closeMenu();
  const l = history.state?.l || 0;
  if (l > depth()) history.replaceState({ ...history.state, l: depth() }, ''); // 前进到已经关掉的弹出页
  if (syncLayers(l)) return;
  render(); scrollTo(0, scrolls.get(here()) || 0);
});

/** 数据变了：原地刷新，不动滚动位置 */
const refresh = () => { const y = scrollY; render(); if (scrollY !== y) scrollTo(0, y); };
onSaved(refresh);

// --- 操作 ---
function closeMenu() { const m = $('.menu', view); if (m && !m.hidden) { m.hidden = true; $('[data-act="menu"]', view).setAttribute('aria-expanded', 'false'); } }
document.addEventListener('click', (e) => { if (!e.target.closest('[data-act="menu"]')) closeMenu(); });
on({
  go: (el) => go(el.dataset.to),
  tab: (el) => goTab(el.dataset.to),
  back,
  camera: openCapture,
  week: () => { setRange(7); goTab('trends'); },
  range: (el) => { setRange(+el.dataset.v); refresh(); $(`[data-act="range"][data-v="${state.range}"]`, view).focus({ preventScroll: true }); },
  menu: (el) => { const m = $('.menu', view); m.hidden = !m.hidden; el.setAttribute('aria-expanded', !m.hidden); },
  entry: (el) => openEntry(state.records.find((r) => r.id === el.dataset.id)),
  async delete(el) {
    if (!(await ask({ title: L('删除这条记录？', 'Delete this record?'), text: L('删除后无法恢复。', 'This can’t be undone.'), ok: L('删除', 'Delete'), danger: true }))) return;
    if (await commit(() => db.remove(el.dataset.id))) { say(L('已删除', 'Deleted')); back(); }
  },
  backup: exportBackup, csv: exportCSV, labels: exportLabels,
  restore: () => $('#pickBackup').click(),
  async clear() {
    if (isEmpty()) return say(L('暂无数据', 'No data yet'));
    const { records: r, meds: m, doses: d } = state;
    if (!(await ask({ title: L('清空全部数据？', 'Delete all data?'), ok: L('继续', 'Continue'), danger: true, text: L(`将永久删除 ${r.length} 条血压记录、${m.length} 种药品和 ${d.length} 条服药记录，无法撤销。建议先备份。`, `This permanently deletes ${r.length} readings, ${m.length} medications and ${d.length} doses. Consider backing up first.`) }))) return;
    if (!(await ask({ title: L('再次确认：全部删除？', 'Are you sure? Delete everything?'), ok: L('全部删除', 'Delete everything'), danger: true }))) return;
    if (await commit(db.clearAll)) { goTab('today'); say(L('已清空', 'All data deleted')); }
  },
  retry: start,
});
function setRange(n) { state.range = n; prefs.set('v2.range', n); P.setPick(null); }

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.toggle) { prefs.set(el.dataset.toggle, el.checked); if (el.dataset.toggle === 'calNames') { refreshCalendar(); refresh(); } }
  if ('lang' in el.dataset) { setLangPref(el.value); refresh(); }
});
const pickFile = (id, fn) => $(id).addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) fn(f); });
// 安卓上很多机型把 .json 记成 application/octet-stream；只给一个非图片的通配类型，两种都能选，也不会牵扯相机
if (/Android/i.test(navigator.userAgent)) $('#pickBackup').accept = 'application/*';
pickFile('#pickBackup', async ([f]) => { if (await restore(f)) refresh(); });
pickFile('#pickPhotos', (f) => addFiles(f, false));
pickFile('#pickCamera', (f) => addFiles(f, true));

// --- 时间流逝、切回前台 ---
let minute = Math.floor(Date.now() / 60e3);
const tick = () => { const m = Math.floor(Date.now() / 60e3); if (m !== minute && ready) { minute = m; if (!depth() && !$('.menu:not([hidden])', view) && document.activeElement?.tagName !== 'SELECT') refresh(); } };
setInterval(tick, 5e3);
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !ready) return;
  try { await load(); } catch { return; } // 旧版页面里可能刚改过数据
  if (!depth()) refresh(); else refreshDay();
});
addEventListener('languagechange', () => { if (getLangPref() === 'auto') { setLangPref('auto'); refresh(); } });

// --- 启动 ---
let ready = false;
async function start() {
  try { await load(); } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="fail">${icon('warn')}<p>${L('暂时读不出数据。请关闭无痕浏览后重试。', 'Can’t read your data right now. Turn off private browsing and try again.')}</p><button class="btn" data-act="retry">${L('重试', 'Try again')}</button></div>`;
    return;
  }
  ready = true;
  const camera = location.hash === '#camera'; // 主屏幕快捷方式：直接进相机
  history.replaceState({ d: 0, l: 0 }, '', camera ? '#today' : location.hash || '#today');
  render();
  if (camera) openCapture();
}
applyDocument();
listen();
start();
// 两个版本共用根目录的 Service Worker：公共代码只缓存一份，不会一新一旧
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('../sw.js').catch((e) => console.warn('Service Worker registration failed', e));
