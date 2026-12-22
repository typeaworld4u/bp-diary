import * as db from './db.js';
import { recognize, LIMITS } from './recognizer.js';
import { readPhotoTime } from './exif.js';
import { loadImage, shrinkImage, imageToData, makeThumb, photoKey, rotateImage } from './image.js';
import { classify, LEVELS, fmtDate, fmtTime, fmtDateTime, fmtMonthDay, dayTitle, dayShort, toLocalInput, fromLocalInput, stats } from './bp.js';
import { lineChart, doseChart } from './chart.js';
import { dateKey, addDays, slotTime, slotsFor, currentSlots, mergeTimes, summarize, lastDoseBefore, reminderTimes, cleanMed, cleanDose, buildICS } from './meds.js';
import { t, lang, getLangPref, setLangPref, applyDocument } from './i18n.js';
import { openCamera } from './camera.js';
import './version.js';

const { version: APP_VERSION, date: APP_DATE } = self.APP_VERSION;

// ---------------------------------------------------------------------------
// 状态 & 工具
// ---------------------------------------------------------------------------
const $ = (s, root = document) => root.querySelector(s);
const view = $('#view');
const sheet = $('#sheet');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const prefs = {
  get(k, d) { try { const v = localStorage.getItem('bp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bp.' + k, JSON.stringify(v)); } catch {} },
};

const state = {
  tab: 'home',
  records: [],
  meds: [],   // 用药计划
  doses: [],  // 服药记录
  range: prefs.get('range', 30),
  showTable: false,
  showDoseTable: false,
};

const TABS = ['home', 'history', 'trends', 'settings'];
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** 线性图标（24×24，描边） */
const ICONS = {
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>',
  crop: '<path d="M7 3v14h14"/><path d="M3 7h14v14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18.5h2"/>',
  chart: '<path d="M4 19h16"/><path d="M5 15l4-4 4 3 6-7"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  pill: '<rect x="2.5" y="8" width="19" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="M9.2 9.2l5.6 5.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2400);
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function badge(sys, dia) {
  const c = classify(sys, dia);
  return c ? `<span class="badge tone-${c.tone}">${esc(c.label)}</span>` : '';
}

/** 分级刻度条：6 段，当前所在分级高亮 */
function levelMeter(sys, dia) {
  const c = classify(sys, dia);
  if (!c) return '';
  return `<div class="meter" role="img" aria-label="${esc(c.label)}">
    ${LEVELS.map((L) => `<span class="seg tone-${L.tone}${L.key === c.key ? ' on' : ''}"></span>`).join('')}
  </div>`;
}

/** 读数卡片：收缩压 / 舒张压 / 脉搏三栏 + 分级刻度条。首页与详情页共用 */
function readingCard(r, { eyebrow = '', clickable = false } = {}) {
  const cell = (cls, lab, val, unit) => `<div class="rc-cell ${cls}">
      <div class="rc-lab">${lab}</div>
      <div class="rc-num num">${val ?? '—'}</div>
      <div class="rc-unit">${esc(unit)}</div>
    </div>`;
  return `<section class="card rc${clickable ? ' tap' : ''}"${clickable ? ` data-edit="${r.id}" role="button" tabindex="0"` : ''}>
    <div class="rc-head">
      <div class="rc-when">${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ''}<span class="rc-time">${esc(dayShort(r.time))} ${fmtTime(r.time)}</span></div>
      ${badge(r.sys, r.dia)}
    </div>
    <div class="rc-grid">
      ${cell('sys', `<i class="dot sys"></i>${esc(t('sys'))}`, r.sys, t('mmHg'))}
      ${cell('dia', `<i class="dot dia"></i>${esc(t('dia'))}`, r.dia, t('mmHg'))}
      ${cell('pulse', `${icon('heart')}${esc(t('detail.pulse'))}`, r.pulse, t('bpm'))}
    </div>
    ${levelMeter(r.sys, r.dia)}
    <div class="meter-ends"><span>${esc(LEVELS[0].label)}</span><span>${esc(LEVELS[LEVELS.length - 1].label)}</span></div>
    ${clickable && r.note ? `<div class="rc-foot"><span class="rc-note">${esc(r.note)}</span>${icon('chevron')}</div>` : ''}
  </section>`;
}

function timeSourceNote(src) {
  return {
    exif: ['ok', t('ts.exif')],
    camera: ['ok', t('ts.camera')],
    file: ['warn', t('ts.file')],
    now: ['warn', t('ts.now')],
    manual: ['', ''],
  }[src] || ['', ''];
}

const errText = (e) => (e?.code ? t(e.code) : e?.message || String(e));

async function reload() {
  [state.records, state.meds, state.doses] = await Promise.all([db.getAll(), db.meds.getAll(), db.doses.getAll()]);
  state.meds.sort((a, b) => a.createdAt - b.createdAt);
}
const hasData = () => state.records.length + state.meds.length + state.doses.length > 0;

// ---------------------------------------------------------------------------
// 识别：优先放到后台线程（Web Worker），不支持时退回主线程
// ---------------------------------------------------------------------------
let worker = null, workerSeq = 0;
const workerJobs = new Map();
function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('./recognize-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const job = workerJobs.get(e.data.id);
      if (!job) return;
      workerJobs.delete(e.data.id);
      e.data.error ? job.reject(new Error(e.data.error)) : job.resolve(e.data.res);
    };
    worker.onerror = (e) => {
      // 模块加载失败等：改用主线程，并把等待中的任务在主线程重跑
      console.warn('recognize worker unavailable, falling back to main thread', e.message);
      worker = false;
      for (const job of workerJobs.values()) job.fallback();
      workerJobs.clear();
    };
  } catch {
    worker = false;
  }
  return worker;
}
function recognizeAsync(data, opts) {
  const w = getWorker();
  const local = () => new Promise((r) => setTimeout(r, 30)).then(() => recognize(data, opts));
  if (!w) return local();
  return new Promise((resolve, reject) => {
    const id = ++workerSeq;
    workerJobs.set(id, { resolve, reject, fallback: () => local().then(resolve, reject) });
    w.postMessage({ id, img: { width: data.width, height: data.height, data: data.data }, opts });
  });
}

// ---------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------
function go(tab) {
  state.tab = tab;
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  document.querySelectorAll('.tabbar [data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
    b.toggleAttribute('aria-current', b.dataset.tab === tab);
  });
  $('#addWrap').hidden = tab === 'settings';
  closeMenus();
  const title = $('#title');
  title.textContent = t('title.' + tab);
  // 首页标题前显示应用图标
  if (tab === 'home') title.insertAdjacentHTML('afterbegin', '<img class="title-logo" src="icons/icon-192.png" alt="" width="34" height="34">');
  render();
  window.scrollTo(0, 0);
}

function render() {
  ({ home: renderHome, history: renderHistory, trends: renderTrends, settings: renderSettings })[state.tab]();
}

// ---------------------------------------------------------------------------
// 概览
// ---------------------------------------------------------------------------
function emptyState(iconName, title, desc, extra = '') {
  return `<div class="card empty">
    <div class="empty-ic">${icon(iconName)}</div>
    <h3>${esc(title)}</h3><p>${esc(desc)}</p>${extra}
  </div>`;
}

function renderHome() {
  const recs = state.records;
  const hintIOS = isIOS && !isStandalone && !prefs.get('hideInstallHint', false);
  const hint = hintIOS
    ? `<div class="hint">${icon('phone')}<div>${esc(t('home.installHint'))}</div><button class="icon-btn" data-act="hide-hint" aria-label="${esc(t('close'))}">${icon('close')}</button></div>`
    : '';
  if (!recs.length) {
    view.innerHTML = `${hint}
      <div id="medCard">${medCardHtml()}</div>
      ${emptyState('camera', t('home.emptyTitle'), t('home.emptyDesc'), `
        <div class="stack">
          <button class="btn primary" data-act="pick">${icon('camera')}${esc(t('home.pick'))}</button>
          <button class="btn" data-act="manual">${icon('pencil')}${esc(t('home.manual'))}</button>
        </div>`)}
      <div class="section-title">${esc(t('home.tipsTitle'))}</div>
      <div class="card tips">
        <ol>
          <li>${esc(t('home.tip1'))}</li>
          <li>${esc(t('home.tip2'))}</li>
          <li>${esc(t('home.tip3'))}</li>
        </ol>
      </div>`;
    return;
  }
  const last = recs[0];
  const week = recs.filter((r) => r.time > Date.now() - 7 * 86400e3);
  const ws = stats(week);
  view.innerHTML = `${hint}
    ${readingCard(last, { eyebrow: t('home.latest'), clickable: true })}
    <div id="medCard">${medCardHtml()}</div>

    <div class="section-title">${esc(t('home.week'))}</div>
    ${ws ? `<div class="tiles">
      <div class="tile"><div class="tile-lab">${esc(t('home.avgBp'))}</div><div class="tile-val num">${ws.sys}<span class="slash">/</span>${ws.dia}</div><div class="tile-unit">${t('mmHg')}</div></div>
      <div class="tile"><div class="tile-lab">${esc(t('home.avgPulse'))}</div><div class="tile-val num">${ws.pulse ?? '—'}</div><div class="tile-unit">${esc(t('bpm'))}</div></div>
      <div class="tile"><div class="tile-lab">${esc(t('home.count'))}</div><div class="tile-val num">${ws.count}</div><div class="tile-unit">${esc(t('times')) || '&nbsp;'}</div></div>
    </div>` : `<div class="card muted small">${esc(t('home.weekEmpty'))}</div>`}

    <div class="section-title row-title"><span>${esc(t('home.recent'))}</span>${recs.length > 5 ? `<button class="link" data-tab-go="history">${esc(t('home.viewAll'))}${icon('chevron')}</button>` : ''}</div>
    <div class="list">${recs.slice(0, 5).map(rowHtml).join('')}</div>`;
}

function rowHtml(r) {
  const c = classify(r.sys, r.dia);
  const thumb = r.thumb ? `<img class="thumb" src="${r.thumb}" alt="">` : `<div class="thumb ph">${icon('pencil')}</div>`;
  const sub = r.note || (r.source === 'photo' ? t('row.photo') : t('row.manual'));
  return `<button class="row" data-edit="${r.id}">
    <span class="lvl tone-${c?.tone || 'info'}"></span>
    ${thumb}
    <div class="main">
      <div class="vals num">${r.sys}<span class="slash">/</span>${r.dia}${r.pulse ? `<span class="pv">${icon('heart')}${r.pulse}</span>` : ''}</div>
      <div class="sub">${esc(sub)}</div>
    </div>
    <div class="side"><span class="time num">${fmtTime(r.time)}</span>${badge(r.sys, r.dia)}</div>
  </button>`;
}

// ---------------------------------------------------------------------------
// 用药：首页卡片、按天补记、药品编辑、日历提醒
// ---------------------------------------------------------------------------
function slotHtml(s, now, today) {
  const r = s.rec;
  const late = s.date !== today && today;
  const status = r?.status === 'taken' ? `<span class="ok">${icon('check')}${esc(t('med.takenAt', { time: fmtTime(r.time) }))}</span>`
    : r ? esc(t('med.skipped')) : s.planTime <= now ? esc(t('med.notLogged')) : '';
  const data = `data-slot="${esc(s.id)}" data-date="${s.date}"`;
  return `<div class="med-row">
    <button class="med-main" data-act="dose-open" ${data}>
      <span class="med-at num">${s.plan}</span>
      <span class="med-info"><span class="med-name">${esc(s.name)}${s.amount ? ` <small>${esc(s.amount)}</small>` : ''}</span>
      ${late || status ? `<span class="med-sub">${late ? `${esc(t('med.lateLastNight'))} · ` : ''}${status}</span>` : ''}</span>
    </button>
    ${r ? '' : `<button class="btn med-take" data-act="${s.date === dateKey(now) || late ? 'dose-take' : 'dose-open'}" ${data} aria-label="${esc(`${t('med.take')} ${s.plan} ${s.name}`)}">${esc(t('med.take'))}</button>`}
  </div>`;
}

let medCardShown = '';
function medCardHtml() {
  if (!state.meds.length) return (medCardShown = '');
  const now = Date.now();
  const slots = currentSlots(now, state.meds, state.doses);
  return (medCardShown = `<section class="card med-card">
    <div class="card-head"><h2>${esc(t('med.today'))}</h2><button class="link" data-act="med-day">${esc(t('med.backfill'))}${icon('chevron')}</button></div>
    ${slots.length ? slots.map((s) => slotHtml(s, now, dateKey(now))).join('') : `<p class="muted small med-none">${esc(t('med.dayEmpty'))}</p>`}
  </section>`);
}

/** 首页一直开着时，到点或跨过零点后更新“未记录”和日期；内容没变就不动 */
function refreshMedCard() {
  const host = $('#medCard');
  if (!host || document.hidden) return;
  const prev = medCardShown, html = medCardHtml();
  if (html !== prev) host.innerHTML = html;
}

const findSlot = (el) => slotsFor(el.dataset.date, state.meds, state.doses).find((s) => s.id === el.dataset.slot);

async function saveDose(slot, status, time) {
  const { id, medId, name, amount, date, plan, rec } = slot;
  await db.doses.put({ ...rec, id, medId, name, amount, date, plan, status, time });
  db.requestPersist();
  await reload();
  render();
}

async function takeDose(el) {
  const slot = findSlot(el);
  if (!slot || slot.rec) return;
  el.disabled = true;
  const now = Date.now();
  await saveDose(slot, 'taken', now);
  if (!sheet.hidden) openMedDay(slot.date);
  toast(t('med.logged', { time: fmtTime(now) }));
}

/** 某一天的用药，可前后翻日期补记 */
function openMedDay(date = dateKey(Date.now())) {
  const now = Date.now(), today = dateKey(now);
  const slots = slotsFor(date, state.meds, state.doses);
  current = { medDay: date };
  openSheet();
  sheetFrame({
    title: t('med.dayTitle'),
    left: `<button class="btn ghost" data-act="sheet-cancel">${esc(t('close'))}</button>`,
    body: `<div class="day-nav">
        <button class="icon-btn" data-act="med-day-go" data-date="${addDays(date, -1)}" aria-label="${esc(t('med.prevDay'))}">${icon('back')}</button>
        <span>${esc(dayTitle(slotTime(date)))}</span>
        <button class="icon-btn" data-act="med-day-go" data-date="${addDays(date, 1)}" aria-label="${esc(t('med.nextDay'))}" ${date >= today ? 'disabled' : ''}>${icon('chevron')}</button>
      </div>
      <div class="card med-card">${slots.length ? slots.map((s) => slotHtml(s, now)).join('') : `<p class="muted small med-none">${esc(t('med.dayEmpty'))}</p>`}</div>`,
  });
}

/** 一次服药：改状态、改实际时间、清除 */
function openDose(slot, status = slot.rec?.status || 'taken') {
  const back = current?.medDay || current?.back || null;
  // 今天的默认填现在；补记以前的默认填计划时间，由用户核对后保存
  const time = slot.rec?.time || (slot.date === dateKey(Date.now()) ? Date.now() : slot.planTime);
  current = { dose: slot, status, back };
  openSheet();
  sheetFrame({
    title: t('med.doseTitle'),
    left: `<button class="btn ghost" data-act="dose-back">${esc(t('cancel'))}</button>`,
    body: `<div class="group detail-info">
        <div class="item kv"><span class="k">${esc(t('med.drug'))}</span><span class="v wrap">${esc([slot.name, slot.amount].filter(Boolean).join(' '))}</span></div>
        <div class="item kv"><span class="k">${esc(t('med.plan'))}</span><span class="v num">${slot.date} ${slot.plan}</span></div>
      </div>
      <div class="segmented dose-status" role="radiogroup" aria-label="${esc(t('med.status'))}">
        ${['taken', 'skipped'].map((v) => `<button role="radio" data-act="dose-status" data-v="${v}" class="${status === v ? 'active' : ''}" aria-checked="${status === v}">${esc(t('med.' + v))}</button>`).join('')}
      </div>
      <div class="group form" id="doseTime" ${status === 'skipped' ? 'hidden' : ''}>
        <label class="item"><span class="lab">${esc(t('med.actual'))}</span><input type="datetime-local" data-med="time" value="${toLocalInput(time)}"></label>
      </div>
      <p class="err" id="formErr" role="alert" hidden></p>
      ${slot.rec ? `<button class="btn ghost danger block" data-act="dose-clear">${esc(t('med.clear'))}</button>` : ''}`,
    foot: `<button class="btn primary" data-act="dose-save">${esc(t('save'))}</button>`,
  });
}

function closeDose() {
  const back = current?.back;
  if (back) openMedDay(back); else closeSheet();
}

async function saveDoseForm() {
  const { dose: slot, status } = current;
  let time = null;
  if (status === 'taken') {
    time = fromLocalInput(sheet.querySelector('[data-med="time"]').value);
    if (!time) return showErr(t('err.doseTime'));
    if (time > Date.now()) return showErr(t('err.doseFuture'));
    if (Math.abs(time - slot.planTime) > 86400e3) return showErr(t('err.doseFar'));
    // 只改状态、没动时间时，保留原来精确到秒的时间
    if (slot.rec?.time && toLocalInput(slot.rec.time) === toLocalInput(time)) time = slot.rec.time;
  }
  await saveDose(slot, status, time);
  closeDose();
  toast(t('saved'));
}

function openMed(med = null) {
  current = { med, draft: { name: med?.name || '', amount: med?.amount || '', times: med ? med.times.map((x) => x.at) : ['08:00'] } };
  openSheet();
  renderMed();
  if (!med) setTimeout(() => sheet.querySelector('[data-med="name"]')?.focus(), 250);
}

function readMed() {
  const v = (k) => sheet.querySelector(`[data-med="${k}"]`).value.trim();
  current.draft = { name: v('name'), amount: v('amount'), times: [...sheet.querySelectorAll('[data-med="at"]')].map((i) => i.value) };
  return current.draft;
}

const medTimesHtml = (times) => times.map((at, i) => `<div class="item"><input type="time" class="num" data-med="at" value="${esc(at)}" aria-label="${esc(t('med.times'))}">
    ${times.length > 1 ? `<button class="icon-btn" data-act="med-time-del" data-i="${i}" aria-label="${esc(t('med.removeTime'))}">${icon('close')}</button>` : ''}</div>`).join('')
  + (times.length < 6 ? `<button class="item tap med-add" data-act="med-time-add">${icon('plus')}<span>${esc(t('med.addTime'))}</span></button>` : '');

/** 增删时间：只重画时间列表，不碰药名输入框，以免打断正在进行的输入 */
function changeMedTimes(edit) {
  const { times } = readMed();
  edit(times);
  sheet.querySelector('.med-times').innerHTML = medTimesHtml(times);
}
// iOS 上空的时间框什么都不显示，所以新加的时间先给一个常用值
const nextMedTime = (times) => ['20:00', '12:00', '08:00', '22:00', '16:00', '06:00'].find((x) => !times.includes(x)) || '';

function renderMed() {
  const { med, draft } = current;
  sheetFrame({
    title: t(med ? 'med.edit' : 'med.add'),
    body: `<div class="group form">
        <label class="item"><span class="lab">${esc(t('med.name'))}</span><input type="text" data-med="name" maxlength="40" value="${esc(draft.name)}" placeholder="${esc(t('med.namePh'))}"></label>
        <label class="item"><span class="lab">${esc(t('med.amount'))}</span><input type="text" data-med="amount" maxlength="40" value="${esc(draft.amount)}" placeholder="${esc(t('med.amountPh'))}"></label>
      </div>
      <div class="section-title">${esc(t('med.times'))}</div>
      <div class="group med-times">${medTimesHtml(draft.times)}</div>
      <p class="err" id="formErr" role="alert" hidden></p>
      ${med ? `<button class="btn ghost danger block" data-act="med-delete">${esc(t('med.delete'))}</button>` : ''}`,
    foot: `<button class="btn primary" data-act="med-save">${esc(t('save'))}</button>`,
  });
}

async function saveMed() {
  const { med } = current;
  const { name, amount, times } = readMed();
  if (!name) return showErr(t('err.medName'));
  const list = times.filter(Boolean);
  if (!list.length) return showErr(t('err.medTime'));
  await db.meds.put({ ...med, name, amount, times: mergeTimes(med?.times || [], list, med?.id, state.doses, dateKey(Date.now())) });
  db.requestPersist();
  await reload();
  closeSheet();
  render();
  toast(t('saved'));
}

// --- 日历提醒 ---
/** 导出时的内容指纹：时间（以及选择显示的药名）变了，就提示更新日历 */
const calEvents = () => reminderTimes(state.meds).map((at) => {
  const names = state.meds.filter((m) => m.times.some((x) => x.at === at)).map((m) => [m.name, m.amount].filter(Boolean).join(' '));
  return { at, title: prefs.get('calNames', false) ? t('cal.eventMeds', { names: names.join(t('noteSep')) }) : t('cal.eventTitle') };
});
const calSig = (events) => events.map((e) => (prefs.get('calNames', false) ? `${e.at} ${e.title}` : e.at)).join('|');

function calStatus() {
  const saved = prefs.get('calSig', ''), events = calEvents();
  if (!events.length) return saved ? ['warn', t('cal.orphan')] : null;
  if (!saved) return ['', t('cal.none')];
  return saved === calSig(events) ? ['ok', t('cal.done', { times: events.map((e) => e.at).join(' / ') })] : ['warn', t('cal.changed')];
}

function openCalendar() {
  const st = calStatus();
  current = { calendar: true };
  openSheet();
  sheetFrame({
    title: t('cal.title'),
    left: `<button class="btn ghost" data-act="sheet-cancel">${esc(t('close'))}</button>`,
    body: `<p class="muted cal-intro">${esc(t('cal.intro'))}</p>
      <div class="group">${calEvents().map((e) => `<div class="item"><span class="num cal-at">${e.at}</span><span class="muted cal-name">${esc(e.title)}</span></div>`).join('')}</div>
      <div class="group cal-opt"><label class="item">
        <div class="item-main"><div>${esc(t('cal.showNames'))}</div><div class="desc">${esc(t('cal.showNamesDesc'))}</div></div>
        <span class="switch"><input type="checkbox" data-calnames ${prefs.get('calNames', false) ? 'checked' : ''}><span></span></span>
      </label></div>
      ${st[0] === 'warn' ? `<div class="status-msg warn">${icon('alert')}<span>${esc(st[1])}</span></div>` : ''}
      <button class="btn ghost block" data-act="cal-share">${esc(t('cal.share'))}</button>
      <p class="footnote">${esc(t('cal.note1'))}</p><p class="footnote">${esc(t('cal.note2'))}</p>`,
    foot: `<button class="btn primary" data-act="cal-add">${icon('plus')}${esc(t('cal.add'))}</button>`,
  });
}

/** 直接下载 .ics 时系统会打开日历导入页；share 走系统分享菜单，作为备用 */
async function exportCalendar(share) {
  const events = calEvents();
  const blob = new Blob([buildICS({ events })], { type: 'text/calendar;charset=utf-8' });
  if (share) { if (!(await saveFile(t('cal.file'), blob))) return; } else downloadFile(t('cal.file'), blob);
  prefs.set('calSig', calSig(events));
  sheet.querySelector('.status-msg')?.remove(); // “需要更新”的提示已处理
  if (state.tab === 'settings') render();
}

// ---------------------------------------------------------------------------
// 历史记录
// ---------------------------------------------------------------------------
function renderHistory() {
  const recs = state.records;
  if (!recs.length) {
    view.innerHTML = emptyState('list', t('history.emptyTitle'), t('history.emptyDesc'));
    return;
  }
  const groups = new Map();
  for (const r of recs) {
    const k = fmtDate(r.time);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  view.innerHTML = [...groups.values()]
    .map((list) => `<div class="section-title">${esc(dayTitle(list[0].time))}</div><div class="list">${list.map(rowHtml).join('')}</div>`)
    .join('');
}

// ---------------------------------------------------------------------------
// 趋势
// ---------------------------------------------------------------------------
const rangeSince = () => (state.range ? Date.now() - state.range * 86400e3 : 0);
const rangeDoses = () => state.doses.filter((d) => d.status === 'taken' && d.time >= rangeSince()).sort((a, b) => b.time - a.time);

/** 服药时间卡片：散点图 + 按计划统计 + 明细 */
function doseCardsHtml(doses) {
  if (!state.meds.length && !doses.length) return '';
  const plans = reminderTimes(state.meds);
  const sum = summarize(rangeSince(), Date.now(), state.meds, state.doses);
  return `<div class="card">
      <div class="card-head"><h2>${esc(t('trends.doseChart'))}</h2></div>
      ${doses.length ? `<div class="legend">
        <span><i class="pt"></i>${esc(t('trends.doseTaken'))}</span>
        ${plans.length ? `<span><i class="dash"></i>${esc(t('trends.dosePlan', { times: plans.join(' / ') }))}</span>` : ''}
      </div>
      <div id="doseChart"></div>` : `<div class="chart-empty">${esc(t('trends.doseEmpty'))}</div>`}
      <p class="dose-sum">${esc(t('trends.doseSum', sum))}</p>
      ${sum.missing ? `<p class="footnote">${esc(t('trends.doseNote'))}</p>` : ''}
    </div>
    ${doses.length ? `<div class="card">
      <div class="card-head"><h2>${esc(t('trends.doseTable'))}</h2><button class="link" data-act="toggle-doses">${esc(t(state.showDoseTable ? 'trends.collapse' : 'trends.expand'))}</button></div>
      ${state.showDoseTable ? `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(t('med.drug'))}</th><th>${esc(t('med.plan'))}</th><th>${esc(t('med.actualShort'))}</th></tr></thead><tbody>
        ${doses.map((d) => `<tr><td class="drug">${esc([d.name, d.amount].filter(Boolean).join(' '))}</td><td>${d.date} ${d.plan}</td><td>${dateKey(d.time) === d.date ? '' : `${fmtMonthDay(d.time)} `}${fmtTime(d.time)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
    </div>` : ''}`;
}

function renderTrends() {
  const ranges = [[7, 'trends.range7'], [30, 'trends.range30'], [90, 'trends.range90'], [0, 'trends.rangeAll']];
  const recs = state.records.filter((r) => r.time >= rangeSince());
  const st = stats(recs);
  const doses = rangeDoses();
  const seg = `<div class="segmented" role="tablist">${ranges.map(([v, k]) => `<button role="tab" data-range="${v}" class="${state.range === v ? 'active' : ''}" aria-selected="${state.range === v}">${esc(t(k))}</button>`).join('')}</div>`;
  if (!st) {
    view.innerHTML = `${seg}${doses.length ? '' : emptyState('chart', t('trends.emptyTitle'), t('trends.emptyDesc'))}${doseCardsHtml(doses)}`;
    drawCharts(recs);
    return;
  }
  const dist = LEVELS.map((L) => ({ L, n: recs.filter((r) => classify(r.sys, r.dia)?.key === L.key).length })).filter((d) => d.n);
  const stat = (label, value, hint = '') => `<div class="tile"><div class="tile-lab">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</div><div class="tile-val num">${value}</div></div>`;
  view.innerHTML = `${seg}
    <div class="card">
      <div class="card-head"><h2>${esc(t('trends.bpChart'))}</h2><span class="unit">${t('mmHg')}</span></div>
      <div class="legend">
        <span><i style="background:var(--sys)"></i>${esc(t('sys'))}</span>
        <span><i style="background:var(--dia)"></i>${esc(t('dia'))}</span>
        <span><i class="dash"></i>${esc(t('trends.ref'))}</span>
      </div>
      <div id="bpChart"></div>
    </div>
    <div class="card">
      <div class="card-head"><h2>${esc(t('trends.pulseChart'))}</h2><span class="unit">${esc(t('bpm'))}</span></div>
      <div id="pulseChart"></div>
    </div>
    ${doseCardsHtml(doses)}
    <div class="section-title">${esc(t('trends.stats'))}</div>
    <div class="tiles two">
      ${stat(t('home.avgBp'), `${st.sys}<span class="slash">/</span>${st.dia}`)}
      ${stat(t('home.avgPulse'), st.pulse ?? '—')}
      ${stat(t('trends.sysRange'), `${st.sysMin}–${st.sysMax}`)}
      ${stat(t('trends.diaRange'), `${st.diaMin}–${st.diaMax}`)}
      ${stat(t('trends.morning'), st.morning ? `${st.morning.sys}<span class="slash">/</span>${st.morning.dia}` : '—', t('trends.morningHint'))}
      ${stat(t('trends.evening'), st.evening ? `${st.evening.sys}<span class="slash">/</span>${st.evening.dia}` : '—', t('trends.eveningHint'))}
      ${stat(t('trends.overRate'), `${st.overRate}<small>%</small>`)}
      ${stat(t('home.count'), st.count)}
    </div>
    <div class="card">
      <div class="card-head"><h2>${esc(t('trends.dist'))}</h2></div>
      <div class="dist">${dist.map(({ L, n }) => `<div class="dist-row"><span class="dist-lab">${esc(L.label)}</span><div class="dist-bar tone-${L.tone}"><div style="width:${Math.max(2, (n / st.count) * 100)}%"></div></div><span class="n num">${n}</span></div>`).join('')}</div>
      <p class="footnote">${esc(t('trends.distNote'))}</p>
    </div>
    <div class="card">
      <div class="card-head"><h2>${esc(t('trends.table'))}</h2><button class="link" data-act="toggle-table">${esc(t(state.showTable ? 'trends.collapse' : 'trends.expand'))}</button></div>
      ${state.showTable ? `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(t('trends.time'))}</th><th>${esc(t('sysShort'))}</th><th>${esc(t('diaShort'))}</th><th>${esc(t('pulse'))}</th></tr></thead><tbody>
        ${recs.map((r) => `<tr><td>${fmtDateTime(r.time)}</td><td>${r.sys}</td><td>${r.dia}</td><td>${r.pulse ?? '—'}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
    </div>`;
  drawCharts(recs);
}

function drawCharts(recs) {
  const css = getComputedStyle(document.documentElement);
  const sysC = css.getPropertyValue('--sys').trim(), diaC = css.getPropertyValue('--dia').trim(), pC = css.getPropertyValue('--pulse').trim();
  const bp = $('#bpChart'), pc = $('#pulseChart'), dc = $('#doseChart');
  const doses = rangeDoses(), doseC = css.getPropertyValue('--dose').trim();
  // 几张图共用同一段日期轴，上下能对齐着看
  const times = [...recs, ...doses].map((x) => x.time);
  const extent = doses.length ? [times.reduce((a, b) => Math.min(a, b)), times.reduce((a, b) => Math.max(a, b))] : null;
  if (bp) lineChart(bp, {
    data: recs,
    series: [{ key: 'sys', label: t('sys'), color: sysC }, { key: 'dia', label: t('dia'), color: diaC }],
    refs: [{ value: 135, label: '135' }, { value: 85, label: '85' }],
    unit: t('mmHg'), height: 230, extent,
    marks: doses.length ? { label: t('trends.lane'), color: doseC, times: doses.map((d) => d.time), guides: state.range === 7 } : null,
    note: (d) => { const x = lastDoseBefore(d.time, state.doses); return x ? t('trends.lastDose', { time: (dateKey(x.time) === dateKey(d.time) ? '' : `${fmtMonthDay(x.time)} `) + fmtTime(x.time) }) : ''; },
  });
  if (pc) lineChart(pc, { data: recs, series: [{ key: 'pulse', label: t('pulse'), color: pC }], unit: t('bpm'), height: 150, step: 10, extent });
  if (dc) doseChart(dc, { doses, plans: reminderTimes(state.meds), color: doseC, extent, planLabel: t('med.plan'), takenLabel: t('med.actualShort') });
}

// ---------------------------------------------------------------------------
// 设置
// ---------------------------------------------------------------------------
function labelStats() {
  const photos = state.records.filter((r) => r.recognized);
  const fixed = photos.filter((r) => diffFields(r.recognized, r).length).length;
  return t('settings.labelsStat', { n: photos.length, k: fixed });
}

async function renderSettings() {
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch {}
  const debug = prefs.get('debug', false);
  const lp = getLangPref();
  const cal = calStatus();
  const langs = [['auto', t('settings.langAuto')], ['zh', '中文'], ['en', 'English']];
  const storage = persisted ? ['ok', t('settings.persisted')] : isStandalone ? ['ok', t('settings.standalone')] : ['warn', t('settings.volatile')];
  view.innerHTML = `
    <div class="section-title">${esc(t('settings.language'))}</div>
    <div class="segmented lang" role="radiogroup" aria-label="${esc(t('settings.language'))}">
      ${langs.map(([v, l]) => `<button role="radio" data-lang="${v}" class="${lp === v ? 'active' : ''}" aria-checked="${lp === v}">${esc(l)}</button>`).join('')}
    </div>

    <div class="section-title">${esc(t('med.section'))}</div>
    <div class="group">
      ${state.meds.map((m) => `<button class="item tap" data-act="med-edit" data-med="${esc(m.id)}"><div class="item-main"><div>${esc(m.name)}${m.amount ? ` <span class="muted">${esc(m.amount)}</span>` : ''}</div><div class="desc num">${m.times.map((x) => x.at).join(' / ')}</div></div>${icon('chevron', 'chev')}</button>`).join('')}
      <button class="item tap med-add" data-act="med-add">${icon('plus')}<div class="item-main"><div>${esc(t('med.add'))}</div>${state.meds.length ? '' : `<div class="desc">${esc(t('med.empty'))}</div>`}</div></button>
      ${cal ? `<button class="item tap" data-act="${state.meds.length ? 'calendar' : 'cal-dismiss'}"><div class="item-main"><div>${esc(t(state.meds.length ? 'cal.row' : 'cal.title'))}</div><div class="desc status ${cal[0]}">${esc(cal[1])}</div></div>${state.meds.length ? icon('chevron', 'chev') : ''}</button>` : ''}
    </div>

    <div class="section-title">${esc(t('settings.data'))}</div>
    <div class="group">
      <div class="item"><div class="item-main"><div>${esc(t('settings.recordCount', { n: state.records.length }))}</div><div class="desc">${esc(t('settings.localOnly'))}</div></div></div>
      <button class="item tap" data-act="export-csv"><span>${esc(t('settings.exportCsv'))}</span>${icon('chevron', 'chev')}</button>
      <button class="item tap" data-act="export-json"><span>${esc(t('settings.backup'))}</span>${icon('chevron', 'chev')}</button>
      <button class="item tap" data-act="import-json"><span>${esc(t('settings.restore'))}</span>${icon('chevron', 'chev')}</button>
      <button class="item tap danger" data-act="clear"><span>${esc(t('settings.clear'))}</span></button>
    </div>

    <div class="section-title">${esc(t('settings.install'))}</div>
    <div class="group">
      <div class="item"><div class="item-main"><div>${esc(t('settings.storage'))}</div><div class="desc status ${storage[0]}">${esc(storage[1])}</div></div></div>
      <div class="item prose"><p>${esc(isIOS ? t('settings.installIOS') : t('settings.installOther'))}</p><p>${esc(t('settings.backupTip'))}</p></div>
    </div>

    <div class="section-title">${esc(t('settings.recognition'))}</div>
    <div class="group">
      <label class="item">
        <div class="item-main"><div>${esc(t('settings.debug'))}</div><div class="desc">${esc(t('settings.debugDesc'))}</div></div>
        <span class="switch"><input type="checkbox" data-pref="debug" ${debug ? 'checked' : ''}><span></span></span>
      </label>
      <button class="item tap" data-act="export-labels"><div class="item-main"><div>${esc(t('settings.exportLabels'))}</div><div class="desc">${esc(labelStats())}</div></div>${icon('chevron', 'chev')}</button>
      <div class="item prose"><p>${esc(t('settings.recogNote'))}</p><p>${esc(t('settings.labelsNote'))}</p></div>
    </div>

    <div class="section-title">${esc(t('settings.levels'))}</div>
    <div class="group">
      <div class="item prose"><p>${esc(t('settings.levelsOffice'))}</p><p>${esc(t('settings.levelsHome'))}</p></div>
    </div>

    <div class="section-title">${esc(t('settings.about'))}</div>
    <div class="group">
      <div class="item"><div class="item-main"><div>${esc(t('settings.version'))}</div><div class="desc">${esc(t('settings.updated', { date: APP_DATE }))}</div></div><span class="muted num">v${APP_VERSION}</span></div>
      <a class="item tap" href="https://github.com/typeaworld4u/bp-diary" target="_blank" rel="noopener"><div class="item-main"><div>${esc(t('settings.source'))}</div><div class="desc">${esc(t('settings.license'))}</div></div>${icon('chevron', 'chev')}</a>
    </div>
    <p class="colophon">${esc(t('appName'))} · ${esc(t('settings.localOnly'))}</p>`;
}

// ---------------------------------------------------------------------------
// 导入 / 导出
// ---------------------------------------------------------------------------
async function saveFile(name, blob) {
  const file = new File([blob], name, { type: blob.type });
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  downloadFile(name, blob);
  return true;
}

function downloadFile(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function exportCSV() {
  const recs = [...state.records].sort((a, b) => a.time - b.time);
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const head = ['csv.date', 'csv.time', 'csv.sys', 'csv.dia', 'csv.pulse', 'csv.level', 'csv.note', 'csv.source'].map((k) => q(t(k)));
  const lines = [head.join(',')];
  for (const r of recs) {
    lines.push([fmtDate(r.time), fmtTime(r.time), r.sys, r.dia, r.pulse ?? '', q(classify(r.sys, r.dia)?.label ?? ''), q(r.note), q(r.source === 'photo' ? t('row.photo') : t('csv.manual'))].join(','));
  }
  saveFile(t('file.csv', { date: fmtDate(Date.now()) }), new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
}

function exportJSON() {
  const payload = { app: 'bp-diary', version: 1, exportedAt: new Date().toISOString(), records: state.records, meds: state.meds, doses: state.doses };
  saveFile(t('file.json', { date: fmtDate(Date.now()) }), new Blob([JSON.stringify(payload)], { type: 'application/json' }));
}

async function importJSON(file) {
  try {
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error(t('import.badFormat')); }
    const list = Array.isArray(data) ? data : data?.records;
    if (!Array.isArray(list)) throw new Error(t('import.badFormat'));
    const pick = (x, clean) => (Array.isArray(x) ? x.map(clean).filter(Boolean) : []);
    const meds = pick(data.meds, cleanMed), doses = pick(data.doses, cleanDose); // 旧备份没有这两项
    const valid = list.filter((r) => r && Number.isFinite(r.time) && Number.isFinite(r.sys) && Number.isFinite(r.dia));
    const hasMeds = meds.length + doses.length > 0;
    if (!valid.length && !hasMeds) throw new Error(t('import.none'));
    if (!confirm(t(hasMeds ? 'import.confirmMeds' : 'import.confirm', { n: valid.length, m: meds.length, k: doses.length }))) return;
    await db.importAll({ records: valid, meds, doses });
    await reload();
    render();
    toast(hasMeds ? t('import.doneAll') : t('import.done', { n: valid.length }));
  } catch (e) {
    alert(t('import.failed', { msg: e.message }));
  }
}

// ---------------------------------------------------------------------------
// 拍照识别流程
// ---------------------------------------------------------------------------
let queue = [];
let qIndex = 0;
let current = null;

const cameraShots = new WeakSet();

/** 拍照入口：打开应用内相机（含相册入口） */
function startScan() {
  openCamera({
    onCapture(file) { cameraShots.add(file); startImport([file]); },
    onAlbum() { $('#filePick').click(); },
    onSystemCamera() { $('#camPick').click(); },
  });
}

async function startImport(files) {
  queue = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if (!queue.length) return;
  qIndex = 0;
  openSheet();
  await processCurrent();
}

function openSheet() {
  sheet.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  sheet.hidden = true;
  sheet.innerHTML = '';
  document.body.style.overflow = '';
  if (current?.url) URL.revokeObjectURL(current.url);
  current = null;
  queue = [];
}

function sheetFrame({ title, left = `<button class="btn ghost" data-act="sheet-cancel">${esc(t('cancel'))}</button>`, right = '', body, foot }) {
  sheet.innerHTML = `
    <div class="sheet-head">${left}<h2>${esc(title)}</h2><div class="right">${right}</div></div>
    <div class="sheet-body">${body}</div>
    ${foot ? `<div class="sheet-foot"><div class="inner">${foot}</div></div>` : ''}`;
}

const countTitle = (key, keyN) => (queue.length > 1 ? t(keyN, { i: qIndex + 1, n: queue.length }) : t(key));

async function processCurrent() {
  const file = queue[qIndex];
  sheetFrame({
    title: countTitle('sheet.recognizing', 'sheet.recognizingN'),
    body: `<div class="loading"><div class="scan-anim">${icon('camera')}</div><div>${esc(t('sheet.loading'))}</div></div>`,
  });
  await nextFrame();
  try {
    const timing = {}; let t0 = performance.now();
    const lap = (k) => { const n = performance.now(); timing[k] = Math.round(n - t0); t0 = n; };
    let [{ img, url }, ts, key] = await Promise.all([
      loadImage(file),
      cameraShots.has(file) ? { date: new Date(file.lastModified), source: 'camera' } : readPhotoTime(file),
      photoKey(file),
    ]);
    const origSize = `${img.naturalWidth}×${img.naturalHeight}`;
    lap('load');
    ({ img, url } = await shrinkImage(img, url, 2048));
    lap('shrink');
    let data = imageToData(img, 1400);
    lap('pixels');
    await nextFrame();
    let res = await recognizeAsync(data, { debug: prefs.get('debug', false) });
    lap('recognize');
    // 识别时发现屏幕是侧着/倒着的：把照片摆正，后续显示、框选、缩略图都用摆正后的图
    const autoRotated = res.debug?.rotation || 0;
    if (autoRotated) {
      const r = await rotateImage(img, autoRotated);
      URL.revokeObjectURL(url);
      ({ img, url } = r);
      data = imageToData(img, 1400);
      lap('rotate');
      res = rotateResultDebug(res);
    }
    const dup = await db.findByPhotoKey(key);
    lap('dedupe');
    res.timing = { size: origSize, ...timing };
    if (current?.url) URL.revokeObjectURL(current.url);
    current = {
      file, img, url, data, res, key, dup, autoRotated,
      time: ts.date.getTime(), timeSource: ts.source,
      rect: null, cropping: false,
      values: { sys: res.sys ?? '', dia: res.dia ?? '', pulse: res.pulse ?? '' },
      note: '',
      first: recogSummary(res), // 首次（自动）识别结果，框选重识别不会覆盖
    };
    renderReview();
  } catch (e) {
    sheetFrame({
      title: t('sheet.failTitle'),
      body: emptyState('alert', errText(e), file.name),
      foot: `<button class="btn" data-act="skip">${esc(t(qIndex + 1 < queue.length ? 'sheet.skipNext' : 'close'))}</button>`,
    });
  }
}

/** 照片已摆正后，识别结果的“旋转角度/区域”需相应更新（数值不变） */
function rotateResultDebug(res) {
  if (!res.debug) return res;
  const deg = res.debug.rotation;
  const { x, y, w, h } = res.debug.rect;
  const rect = deg === 90 ? { x: 1 - y - h, y: x, w: h, h: w }
    : deg === 180 ? { x: 1 - x - w, y: 1 - y - h, w, h }
    : deg === 270 ? { x: y, y: 1 - x - w, w: h, h: w }
    : res.debug.rect;
  return { ...res, debug: { ...res.debug, rect, rotation: 0, rotatedFrom: deg } };
}

async function rotateCurrent() {
  const c = current;
  Object.assign(c.values, pickValues(readForm()));
  c.note = readForm().note;
  try {
    const r = await rotateImage(c.img, 90);
    URL.revokeObjectURL(c.url);
    c.img = r.img; c.url = r.url;
  } catch (e) {
    toast(errText(e));
    return renderReview();
  }
  c.data = imageToData(c.img, 1400);
  c.autoRotated = ((c.autoRotated || 0) + 90) % 360;
  c.rect = null;
  await nextFrame();
  const res = await recognizeAsync(c.data, { rotations: [0], debug: prefs.get('debug', false) });
  c.res = res;
  if (res.ok) c.values = { sys: res.sys, dia: res.dia, pulse: res.pulse ?? '' };
  renderReview();
}

const pickValues = (f) => ({ sys: f.sys, dia: f.dia, pulse: f.pulse });

function confClass(field) {
  const c = current.res.confidence?.[field] ?? 0;
  return current.values[field] === '' || c < 0.6 ? 'low' : '';
}

/** 三个数值输入框 */
function fieldsHtml(values, lowFn = () => '') {
  const field = (k, label, color, unit) => {
    const low = lowFn(k);
    return `
    <label class="field ${low}">
      <span class="lab"><i class="dot" style="background:${color}"></i>${esc(label)}${low ? `<em class="chk">${esc(t('review.check'))}</em>` : ''}</span>
      <input data-field="${k}" inputmode="numeric" pattern="[0-9]*" maxlength="3" value="${esc(values[k] ?? '')}" aria-label="${esc(label)}" placeholder="—">
      <span class="u">${esc(unit)}</span>
    </label>`;
  };
  return `<div class="fields">
    ${field('sys', t('sys'), 'var(--sys)', t('mmHg'))}
    ${field('dia', t('dia'), 'var(--dia)', t('mmHg'))}
    ${field('pulse', t('pulse'), 'var(--pulse)', t('bpm'))}
  </div>`;
}

/** 时间、备注、快捷标签 */
function metaFormHtml(time, note, tsNote) {
  const chips = t('chips');
  return `<div class="group form">
      <label class="item">
        <span class="lab">${esc(t('form.time'))}</span>
        <input type="datetime-local" data-field="time" value="${toLocalInput(time)}">
      </label>
      ${tsNote && tsNote[1] ? `<div class="item note ${tsNote[0]}">${icon(tsNote[0] === 'ok' ? 'check' : 'alert')}<span>${esc(tsNote[1])}</span></div>` : ''}
      <label class="item">
        <span class="lab">${esc(t('form.note'))}</span>
        <input type="text" data-field="note" value="${esc(note)}" placeholder="${esc(t('form.notePh'))}" maxlength="60">
      </label>
    </div>
    <div class="chips">${chips.map((c) => `<button data-chip="${esc(c)}" class="${(note || '').includes(c) ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
    <p class="err" id="formErr" role="alert" hidden></p>`;
}

function renderReview() {
  const c = current;
  const n = queue.length;
  const aspect = c.img.naturalWidth / c.img.naturalHeight;
  const status = c.res.ok
    ? `<div class="status-msg ok">${icon('check')}<div>${esc(t('review.ok'))}${c.res.confidence.pulse < 0.6 ? ' ' + esc(t('review.pulseMissing')) : ''}</div></div>`
    : `<div class="status-msg warn">${icon('alert')}<div>${esc(t('review.fail'))}</div></div>`;
  const cropUi = c.cropping
    ? `<div class="crop" id="crop"><div class="h" data-h="tl"></div><div class="h" data-h="tr"></div><div class="h" data-h="bl"></div><div class="h" data-h="br"></div></div>`
    : '';
  sheetFrame({
    title: countTitle('sheet.review', 'sheet.reviewN'),
    right: n > 1 ? `<button class="btn ghost" data-act="skip">${esc(t('skip'))}</button>` : '',
    body: `
      <div class="photo-box" id="photoBox" style="width:min(100%, calc(40vh * ${aspect.toFixed(4)}))">
        <img src="${c.url}" alt="${esc(t('review.photoAlt'))}" draggable="false">${cropUi}
        ${c.autoRotated && !c.cropping ? `<span class="photo-tag">${icon('rotate')}${esc(t('review.autoRotated', { deg: c.autoRotated }))}</span>` : ''}
      </div>
      ${c.cropping
        ? `<div class="crop-tip">${esc(t('review.cropTip'))}</div>
           <div class="tools"><button class="btn" data-act="crop-cancel">${esc(t('cancel'))}</button><button class="btn primary" data-act="crop-run">${esc(t('review.cropRun'))}</button></div>`
        : `<div class="tools">
             <button class="pill" data-act="rotate" aria-label="${esc(t('review.rotateAria'))}">${icon('rotate')}${esc(t('review.rotate'))}</button>
             <button class="pill" data-act="crop-start">${icon('crop')}${esc(t('review.crop'))}</button>
           </div>`}
      ${status}
      ${c.dup ? `<div class="status-msg warn">${icon('copy')}<div>${esc(t('review.dup', { time: fmtDateTime(c.dup.time), sys: c.dup.sys, dia: c.dup.dia }))}</div></div>` : ''}
      ${fieldsHtml(c.values, confClass)}
      ${metaFormHtml(c.time, c.note, timeSourceNote(c.timeSource))}
      ${prefs.get('debug', false) ? debugHtml(c.res) : ''}`,
    foot: `<button class="btn primary" data-act="save-photo">${esc(t(qIndex + 1 < n ? 'sheet.saveNext' : 'save'))}</button>`,
  });
  if (c.cropping) setupCrop();
  if (prefs.get('debug', false)) drawDebug(c.res);
}

function debugHtml(res) {
  const d = res.debug;
  if (!d) return `<div class="debug">${esc(t('debug.none', { ms: res.elapsed }))}</div>`;
  const line = t('debug.line', {
    rect: ['x', 'y', 'w', 'h'].map((k) => d.rect[k].toFixed(2)).join(','),
    rot: d.rotatedFrom ? t('debug.rot', { deg: d.rotatedFrom }) : '',
    pol: t(d.polarity === 'dark' ? 'debug.dark' : 'debug.light'),
    shear: d.shear.toFixed(3), D: d.D, score: res.score,
    conf: `${res.confidence.sys}/${res.confidence.dia}/${res.confidence.pulse}`, ms: res.elapsed,
  });
  const steps = res.timing ? `<br>${esc(t('debug.steps'))}: ${esc(Object.entries(res.timing).map(([k, v]) => `${k} ${v}`).join(' · '))}` : '';
  return `<div class="debug"><canvas id="dbgCanvas"></canvas>${esc(line)}${steps}</div>`;
}

function drawDebug(res) {
  const d = res.debug, cv = $('#dbgCanvas');
  if (!d || !cv || !d.mask) return;
  cv.width = d.maskW; cv.height = d.maskH;
  const ctx = cv.getContext('2d');
  const im = ctx.createImageData(d.maskW, d.maskH);
  for (let i = 0; i < d.mask.length; i++) {
    const v = d.mask[i] ? 30 : 250;
    im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v;
    im.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  const colors = { sys: '#ec4647', dia: '#257de0', pulse: '#1a7f37' };
  ctx.lineWidth = 2;
  ctx.font = 'bold 14px sans-serif';
  for (const b of d.boxes) {
    ctx.strokeStyle = colors[b.role] || '#d4a72c';
    ctx.strokeRect(b.x0 - 1, b.y0 - 1, b.x1 - b.x0 + 3, b.y1 - b.y0 + 3);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillText(String(b.digit), b.x0, Math.max(12, b.y0 - 4));
  }
}

function setupCrop() {
  const box = $('#photoBox'), crop = $('#crop');
  const r = current.rect || (current.rect = { x: 0.15, y: 0.2, w: 0.7, h: 0.4 });
  const layout = () => {
    crop.style.left = r.x * 100 + '%'; crop.style.top = r.y * 100 + '%';
    crop.style.width = r.w * 100 + '%'; crop.style.height = r.h * 100 + '%';
  };
  layout();
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const MIN = 0.06;
  let mode = null, sx = 0, sy = 0, s0 = null;
  crop.addEventListener('pointerdown', (e) => {
    mode = e.target.dataset.h || 'move';
    sx = e.clientX; sy = e.clientY; s0 = { ...r };
    crop.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  crop.addEventListener('pointermove', (e) => {
    if (!mode) return;
    const b = box.getBoundingClientRect();
    const dx = (e.clientX - sx) / b.width, dy = (e.clientY - sy) / b.height;
    let { x, y, w, h } = s0;
    if (mode === 'move') {
      x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - h);
    } else {
      if (mode.includes('l')) { const nx = clamp(x + dx, 0, x + w - MIN); w += x - nx; x = nx; }
      if (mode.includes('r')) w = clamp(w + dx, MIN, 1 - x);
      if (mode.includes('t')) { const ny = clamp(y + dy, 0, y + h - MIN); h += y - ny; y = ny; }
      if (mode.includes('b')) h = clamp(h + dy, MIN, 1 - y);
    }
    Object.assign(r, { x, y, w, h });
    layout();
  });
  const end = () => (mode = null);
  crop.addEventListener('pointerup', end);
  crop.addEventListener('pointercancel', end);
}

function readForm() {
  const v = (k) => sheet.querySelector(`[data-field="${k}"]`)?.value.trim() ?? '';
  return { sys: v('sys'), dia: v('dia'), pulse: v('pulse'), time: v('time'), note: v('note') };
}

// ---------------------------------------------------------------------------
// 标注数据：首次识别结果 vs 人工确认后的值
// ---------------------------------------------------------------------------
const VALUE_KEYS = ['sys', 'dia', 'pulse'];
const SAMPLE_SIDE = 1280; // 被修正记录保留的照片长边（识别器在 1000px 以上表现稳定）
const roundRect = (r) => r && Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Math.round(r[k] * 1000) / 1000]));

/** 识别结果中值得留存的部分（不含调试图像） */
function recogSummary(res) {
  return {
    sys: res.sys ?? null, dia: res.dia ?? null, pulse: res.pulse ?? null,
    confidence: res.confidence, score: res.score, ok: !!res.ok,
    rotation: res.debug?.rotation || 0,
    screen: roundRect(res.debug?.rect) || null,
  };
}

/** 与识别结果不同的字段 */
const diffFields = (rec, vals) => VALUE_KEYS.filter((k) => (rec?.[k] ?? null) !== (vals[k] ?? null));

function exportLabels() {
  const photos = state.records.filter((r) => r.recognized).sort((a, b) => a.time - b.time);
  if (!photos.length) return toast(t('labels.none'));
  const fieldErrors = Object.fromEntries(VALUE_KEYS.map((k) => [k, 0]));
  const items = photos.map((r) => {
    const corrected = diffFields(r.recognized, r);
    corrected.forEach((k) => fieldErrors[k]++);
    return {
      id: r.id,
      time: new Date(r.time).toISOString(),
      truth: { sys: r.sys, dia: r.dia, pulse: r.pulse ?? null },
      recognized: r.recognized,
      corrected,
      correctedAt: r.correction ? new Date(r.correction.updatedAt ?? r.correction.at).toISOString() : null,
      imageKind: r.sample ? 'full' : r.thumb ? 'thumb' : null,
      image: r.sample || r.thumb || null,
    };
  });
  const payload = {
    app: 'bp-diary', kind: 'labels', version: 1, appVersion: APP_VERSION, exportedAt: new Date().toISOString(),
    summary: { photos: items.length, corrected: items.filter((i) => i.corrected.length).length, fieldErrors },
    items,
  };
  saveFile(t('file.labels', { date: fmtDate(Date.now()) }), new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }));
}

/** 校验表单，返回记录字段或错误信息 */
function validate(f) {
  const sys = parseInt(f.sys, 10), dia = parseInt(f.dia, 10);
  const pulse = f.pulse === '' ? null : parseInt(f.pulse, 10);
  if (!Number.isFinite(sys) || !Number.isFinite(dia)) return { error: t('err.required') };
  if (sys < 50 || sys > 300) return { error: t('err.sysRange') };
  if (dia < 20 || dia > 200) return { error: t('err.diaRange') };
  if (sys <= dia) return { error: t('err.order') };
  if (pulse != null && (!Number.isFinite(pulse) || pulse < 20 || pulse > 250)) return { error: t('err.pulseRange') };
  const time = fromLocalInput(f.time);
  if (!time) return { error: t('err.time') };
  return { sys, dia, pulse, time, note: f.note };
}

function showErr(msg) {
  const e = $('#formErr');
  if (!e) return alert(msg);
  e.textContent = msg;
  e.hidden = false;
  e.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function savePhoto() {
  const c = current;
  const v = validate(readForm());
  if (v.error) return showErr(v.error);
  const timeEdited = v.time !== fromLocalInput(toLocalInput(c.time));
  const recognized = { ...c.first, appVersion: APP_VERSION };
  if (c.cropRerun) recognized.cropRerun = c.cropRerun;
  const fields = diffFields(c.first, v);
  await db.put({
    ...v,
    source: 'photo',
    timeSource: timeEdited ? 'manual' : c.timeSource,
    thumb: makeThumb(c.img, 480),
    photoKey: c.key,
    recognized,
    // 识别结果被人工修改过：记下改了哪些字段，并保留一张较清晰的照片，供导出标注数据
    ...(fields.length ? { correction: { fields, at: Date.now() }, sample: makeThumb(c.img, SAMPLE_SIDE, null, 0.85) } : {}),
  });
  db.requestPersist();
  await reload();
  render();
  toast(t('saved'));
  await advance();
}

async function advance() {
  qIndex++;
  if (qIndex < queue.length) await processCurrent();
  else closeSheet();
}

// ---------------------------------------------------------------------------
// 记录详情（只读）；编辑、删除放在右上角菜单里
// ---------------------------------------------------------------------------
function openDetail(rec) {
  current = { detail: rec };
  openSheet();
  const c = classify(rec.sys, rec.dia);
  const [tsCls, tsMsg] = timeSourceNote(rec.timeSource);
  const rec0 = rec.recognized;
  const row = (lab, val, extra = '') => `<div class="item kv"><span class="k">${esc(lab)}</span><span class="v ${extra}">${val}</span></div>`;
  sheetFrame({
    title: t('detail.title'),
    left: `<button class="btn ghost" data-act="sheet-cancel">${esc(t('close'))}</button>`,
    right: `<div class="menu-wrap">
        <button class="icon-btn" data-act="detail-menu" aria-label="${esc(t('detail.more'))}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>
        <div class="menu" role="menu" hidden>
          <button role="menuitem" data-act="detail-edit">${icon('pencil')}<span>${esc(t('detail.edit'))}</span></button>
          <button role="menuitem" class="danger" data-act="delete">${icon('trash')}<span>${esc(t('detail.delete'))}</span></button>
        </div>
      </div>`,
    body: `
      ${rec.thumb ? `<div class="photo-box small"><img src="${rec.thumb}" alt="${esc(t('edit.photoAlt'))}"></div>` : ''}
      ${readingCard(rec)}
      <div class="group detail-info">
        ${row(t('detail.time'), esc(fmtDateTime(rec.time)), 'num')}
        ${tsMsg ? `<div class="item kv-note ${tsCls}">${icon(tsCls === 'ok' ? 'check' : 'alert')}<span>${esc(rec.timeSource === 'exif' ? t('ts.exifEdit') : tsMsg)}</span></div>` : ''}
        ${c ? row(t('detail.level'), esc(c.label)) : ''}
        ${row(t('detail.source'), esc(rec.source === 'photo' ? t('row.photo') : t('row.manual')))}
        ${rec0 ? row(t('detail.recognized'), recogLine(rec0, diffFields(rec0, rec)), 'num') : ''}
        ${rec.note ? row(t('detail.note'), esc(rec.note), 'wrap') : ''}
      </div>`,
  });
}

/** 识别结果一行：被修正的数值划掉标出，后面跟「已修正」标记 */
function recogLine(rec0, fixed) {
  const v = (k) => {
    const s = esc(rec0[k] ?? '—');
    return fixed.includes(k) ? `<s class="fixed">${s}</s>` : s;
  };
  return `${v('sys')}/${v('dia')} · ${v('pulse')}${fixed.length ? ` <span class="badge-fix">${esc(t('detail.corrected'))}</span>` : ''}`;
}

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => (m.hidden = true));
  document.querySelectorAll('[aria-haspopup="menu"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

/** 打开/收起按钮旁边的菜单（同一 .menu-wrap 里） */
function toggleMenuFor(btn) {
  const m = btn.closest('.menu-wrap')?.querySelector('.menu');
  if (!m) return;
  const open = m.hidden;
  closeMenus();
  m.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}

// ---------------------------------------------------------------------------
// 手动录入 / 编辑
// ---------------------------------------------------------------------------
function openEditor(rec = null) {
  const isNew = !rec;
  const r = rec || { sys: '', dia: '', pulse: '', time: Date.now(), note: '' };
  current = { editing: r };
  openSheet();
  let tsNote = null;
  if (!isNew) {
    const [cls, msg] = timeSourceNote(r.timeSource);
    tsNote = msg ? [cls, r.timeSource === 'exif' ? t('ts.exifEdit') : msg] : null;
  }
  const rec0 = r.recognized;
  sheetFrame({
    title: t(isNew ? 'edit.new' : 'edit.edit'),
    body: `
      ${r.thumb ? `<div class="photo-box small"><img src="${r.thumb}" alt="${esc(t('edit.photoAlt'))}"></div>` : ''}
      ${rec0 ? `<p class="caption">${esc(t('edit.recognized', { sys: rec0.sys ?? '—', dia: rec0.dia ?? '—', pulse: rec0.pulse ?? '—' }))}</p>` : ''}
      ${fieldsHtml({ sys: r.sys, dia: r.dia, pulse: r.pulse ?? '' })}
      ${metaFormHtml(r.time, r.note || '', tsNote)}`,
    ...(isNew ? {} : { left: `<button class="btn ghost" data-act="edit-cancel">${esc(t('cancel'))}</button>` }),
    foot: `<button class="btn primary" data-act="save-edit">${esc(t('save'))}</button>`,
  });
  if (isNew) setTimeout(() => sheet.querySelector('[data-field="sys"]')?.focus(), 250);
}

async function saveEdit() {
  const r = current.editing;
  const v = validate(readForm());
  if (v.error) return showErr(v.error);
  const timeChanged = r.id && v.time !== fromLocalInput(toLocalInput(r.time));
  const next = {
    ...r, ...v,
    source: r.source || 'manual',
    timeSource: !r.id || timeChanged ? 'manual' : r.timeSource,
  };
  // 照片记录：重新对比首次识别结果，更新修正标记（保存时没修正、后来才改的记录只有缩略图）
  if (r.recognized) {
    const fields = diffFields(r.recognized, v);
    if (fields.length) next.correction = { ...r.correction, fields, at: r.correction?.at ?? Date.now(), updatedAt: Date.now() };
    else delete next.correction; // 改回识别值：清除修正标记（已保留的清晰照片仍留着）
  }
  await db.put(next);
  db.requestPersist();
  await reload();
  render();
  toast(t('saved'));
  // 编辑已有记录：保存后回到详情；新录入：关闭
  const saved = r.id && state.records.find((x) => x.id === r.id);
  if (saved) openDetail(saved);
  else closeSheet();
}

// ---------------------------------------------------------------------------
// 事件
// ---------------------------------------------------------------------------
// 禁用双击放大（iOS 26 上 touch-action: manipulation 对普通区域无效，拦截 dblclick 才行）；双指缩放保留
document.addEventListener('dblclick', (e) => e.preventDefault());

document.addEventListener('click', async (e) => {
  if (!e.target.closest('.menu-wrap')) closeMenus();
  const el = e.target.closest('[data-tab],[data-tab-go],[data-act],[data-edit],[data-range],[data-chip],[data-lang]');
  if (!el) return;
  if (el.dataset.tab) return go(el.dataset.tab);
  if (el.dataset.tabGo) return go(el.dataset.tabGo);
  if (el.dataset.lang) {
    setLangPref(el.dataset.lang);
    return go(state.tab);
  }
  if (el.dataset.edit) {
    const rec = state.records.find((r) => r.id === el.dataset.edit);
    if (rec) openDetail(rec);
    return;
  }
  if (el.dataset.range != null) {
    state.range = Number(el.dataset.range);
    prefs.set('range', state.range);
    return renderTrends();
  }
  if (el.dataset.chip) {
    e.preventDefault();
    const input = sheet.querySelector('[data-field="note"]');
    const parts = input.value.split(/[，,]\s*|\s{2,}/).map((s) => s.trim()).filter(Boolean);
    const i = parts.indexOf(el.dataset.chip);
    if (i >= 0) parts.splice(i, 1); else parts.push(el.dataset.chip);
    input.value = parts.join(t('noteSep'));
    if (current && !current.editing) current.note = input.value;
    el.classList.toggle('on', i < 0);
    return;
  }
  switch (el.dataset.act) {
    case 'pick': return startScan();
    case 'manual': return openEditor();
    case 'hide-hint': prefs.set('hideInstallHint', true); return renderHome();
    case 'toggle-table': state.showTable = !state.showTable; return renderTrends();
    case 'export-csv': return state.records.length ? exportCSV() : toast(t('noData'));
    case 'export-json': return hasData() ? exportJSON() : toast(t('noData'));
    case 'export-labels': return exportLabels();
    case 'import-json': return $('#jsonPick').click();
    case 'clear':
      if (!hasData()) return toast(t('noData'));
      if (confirm(t(state.meds.length + state.doses.length ? 'clear.confirmMeds' : 'clear.confirm1', { n: state.records.length, m: state.meds.length, k: state.doses.length })) && confirm(t('clear.confirm2'))) {
        await db.clearAll(); await reload(); render(); toast(t('clear.done'));
      }
      return;
    case 'sheet-cancel':
      if (queue.length > 1 && qIndex < queue.length - 1 && !confirm(t('sheet.abandon'))) return;
      return closeSheet();
    case 'dose-take': return takeDose(el);
    case 'dose-open': { const slot = findSlot(el); return slot && openDose(slot); }
    case 'dose-status':
      current.status = el.dataset.v;
      sheet.querySelectorAll('[data-act="dose-status"]').forEach((b) => { b.classList.toggle('active', b === el); b.setAttribute('aria-checked', b === el); });
      $('#doseTime').hidden = current.status === 'skipped';
      $('#formErr').hidden = true;
      return;
    case 'dose-save': return saveDoseForm();
    case 'dose-back': return closeDose();
    case 'dose-clear': await db.doses.remove(current.dose.id); await reload(); render(); closeDose(); return toast(t('deleted'));
    case 'med-day': return openMedDay();
    case 'med-day-go': return openMedDay(el.dataset.date);
    case 'med-add': return openMed();
    case 'med-edit': return openMed(state.meds.find((m) => m.id === el.dataset.med));
    case 'med-save': return saveMed();
    case 'med-time-add': return changeMedTimes((x) => x.push(nextMedTime(x)));
    case 'med-time-del': return changeMedTimes((x) => x.splice(Number(el.dataset.i), 1));
    case 'med-delete':
      if (confirm(t('med.deleteConfirm', { name: current.med.name }))) {
        await db.meds.remove(current.med.id); await reload(); closeSheet(); render(); toast(t('deleted'));
      }
      return;
    case 'calendar': return openCalendar();
    case 'cal-dismiss': if (confirm(t('cal.dismiss'))) { prefs.set('calSig', ''); render(); } return;
    case 'cal-add': return exportCalendar(false);
    case 'cal-share': return exportCalendar(true);
    case 'toggle-doses': state.showDoseTable = !state.showDoseTable; return renderTrends();
    case 'skip': return advance();
    case 'save-photo': return savePhoto();
    case 'save-edit': return saveEdit();
    case 'detail-menu': case 'add-menu': return toggleMenuFor(el);
    case 'detail-edit': closeMenus(); return openEditor(current.detail);
    case 'add-scan': closeMenus(); return startScan();
    case 'add-album': closeMenus(); return $('#filePick').click();
    case 'add-manual': closeMenus(); return openEditor();
    case 'edit-cancel': {
      const rec = state.records.find((x) => x.id === current?.editing?.id);
      return rec ? openDetail(rec) : closeSheet();
    }
    case 'delete': {
      closeMenus();
      const id = current?.detail?.id ?? current?.editing?.id;
      if (id && confirm(t('edit.deleteConfirm'))) {
        await db.remove(id); await reload(); closeSheet(); render(); toast(t('deleted'));
      }
      return;
    }
    case 'rotate':
      el.disabled = true;
      el.lastChild.textContent = t('review.rotating');
      return rotateCurrent();
    case 'crop-start':
      Object.assign(current.values, pickValues(readForm()));
      current.note = readForm().note;
      current.cropping = true;
      return renderReview();
    case 'crop-cancel':
      current.cropping = false;
      return renderReview();
    case 'crop-run': {
      const c = current;
      el.disabled = true;
      el.textContent = t('sheet.recognizing') + '…';
      await nextFrame();
      const res = await recognizeAsync(c.data, { rect: { ...c.rect }, debug: prefs.get('debug', false) });
      c.res = res;
      c.cropRerun = { ...recogSummary(res), rect: roundRect(c.rect) };
      c.cropping = false;
      c.values = { sys: res.sys ?? '', dia: res.dia ?? '', pulse: res.pulse ?? '' };
      renderReview();
      toast(t(res.ok ? 'review.reRecognized' : 'review.stillFail'));
      return;
    }
  }
});

// 编辑数值时同步到当前状态，并去掉“请核对”高亮
sheet.addEventListener('input', (e) => {
  const k = e.target.dataset?.field;
  if (!k || !current) return;
  if (k === 'sys' || k === 'dia' || k === 'pulse') e.target.value = e.target.value.replace(/\D/g, '');
  if (current.editing) return;
  if (k === 'note') current.note = e.target.value;
  else if (k in current.values) {
    current.values[k] = e.target.value;
    const f = e.target.closest('.field');
    f?.classList.remove('low');
    f?.querySelector('.chk')?.remove();
  }
});

$('#filePick').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files?.length) startImport(files);
  e.target.value = '';
});
// 安卓上的备份文件选择：
// - 只写 application/json 时，很多机型把下载的 .json 记成 application/octet-stream，文件变灰选不了；
// - 不写或写多个类型时，Chrome 会在选择器里加"拍照"并先申请相机权限，
//   在桌面安装的应用里这一步可能静默失败，导致选择器根本不弹出。
// 所以只给一个非图片的通配类型：两种 MIME 都能选，也不会牵扯相机。选中后由 importJSON 校验内容。
if (/Android/i.test(navigator.userAgent)) $('#jsonPick').setAttribute('accept', 'application/*');
$('#jsonPick').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) importJSON(f);
  e.target.value = '';
});
$('#btnAdd').addEventListener('click', startScan);
$('#camPick').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files?.length) startImport(files);
  e.target.value = '';
});
document.addEventListener('change', (e) => {
  if (e.target.dataset?.pref && !sheet.contains(e.target)) { prefs.set(e.target.dataset.pref, e.target.checked); toast(t('settings.saved')); }
});

sheet.addEventListener('change', (e) => {
  if ('calnames' in e.target.dataset) { prefs.set('calNames', e.target.checked); openCalendar(); if (state.tab === 'settings') render(); }
});
setInterval(refreshMedCard, 30e3);
document.addEventListener('visibilitychange', refreshMedCard);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenus();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.rc.tap')) { e.preventDefault(); e.target.click(); }
});

window.addEventListener('hashchange', () => {
  const tab = location.hash.slice(1);
  if (TABS.includes(tab) && tab !== state.tab) go(tab);
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.tab === 'trends' && drawCharts(state.records.filter((r) => r.time >= rangeSince())), 150);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => state.tab === 'trends' && renderTrends());
// 跟随系统语言时，系统语言变化后刷新
window.addEventListener('languagechange', () => { if (getLangPref() === 'auto') { setLangPref('auto'); go(state.tab); } });

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
(async function init() {
  applyDocument();
  try {
    await reload();
  } catch (e) {
    view.innerHTML = emptyState('alert', t('err.db'), t('err.dbHint', { msg: e.message }));
    return;
  }
  const tab = location.hash.slice(1);
  go(TABS.includes(tab) ? tab : 'home');
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service Worker registration failed', e));
  }
})();

// 暴露给调试控制台
window.__bp = { db, recognize, LIMITS, get lang() { return lang; } };
