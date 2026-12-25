/** 弹出页：录入、服药、药品、日历、图表样式、分级说明 */
import { LEVELS, toLocalInput, fromLocalInput } from '../../js/bp.js';
import { dateKey, addDays, slotTime, slotsFor, mergeTimes } from '../../js/meds.js';
import { t } from '../../js/i18n.js';
import { L, $, esc, icon, on, Fmt, hm, group, row, toggle, segmented, note, foot, prefs } from './core.js';
import { openLayer, closeLayer, frame, ask, say } from './layers.js';
import { db, state, commit, logDose, diffFields, calEvents, calStatus, exportCalendar } from './data.js';
import { checkDose, nextTime } from './plan.js';
import { slotList, timeNote } from './pages.js';
import * as C from './charts.js';

let refresh = () => {};
export const onSaved = (fn) => (refresh = fn);
/** 数据保存后刷新下面的页面 */
export const rerender = () => refresh();

// --- 读数表单：手动录入和照片确认共用 ---
export function metaForm(time, noteText, hint) {
  const parts = split(noteText);
  return `<div class="rows"><label class="row time-row"><span>${L('测量时间', 'Measured at')}</span><input type="datetime-local" data-f="time" value="${toLocalInput(time)}" required>${hint ? `<small>${esc(hint)}</small>` : ''}</label>
    <label class="row"><span>${L('备注', 'Note')}</span><input class="grow" data-f="note" maxlength="60" enterkeyhint="done" placeholder="${L('可选', 'Optional')}" value="${esc(noteText)}"></label></div>
    <div class="chips">${t('chips').map((c) => `<button type="button" data-act="chip" aria-pressed="${parts.includes(c)}" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
}
const split = (s) => String(s || '').split(/[，,]/).map((x) => x.trim()).filter(Boolean);
export const field = (root, k) => $(`[data-f="${k}"]`, root)?.value.trim() ?? '';
export const digits = (el) => { const v = el.value.replace(/\D/g, '').slice(0, 3); if (v !== el.value) el.value = v; return v; };

/** 读出并校验；出错时返回 { error }。时间没改过就保留原来精确到秒的时间 */
export function readReading(root, original) {
  const sys = parseInt(field(root, 'sys'), 10), dia = parseInt(field(root, 'dia'), 10), p = field(root, 'pulse'), pulse = p === '' ? null : parseInt(p, 10);
  const err = !Number.isFinite(sys) || !Number.isFinite(dia) ? 'required' : sys < 50 || sys > 300 ? 'sysRange' : dia < 20 || dia > 200 ? 'diaRange' : sys <= dia ? 'order' : pulse != null && (pulse < 20 || pulse > 250) ? 'pulseRange' : '';
  if (err) return { error: t(`err.${err}`) };
  const time = fromLocalInput(field(root, 'time'));
  if (!time) return { error: t('err.time') };
  const same = original != null && time === fromLocalInput(toLocalInput(original));
  return { value: { sys, dia, pulse, time: same ? original : time, note: field(root, 'note').slice(0, 60) }, timeChanged: !same };
}
export function showError(root, text) {
  const el = $('.err', root);
  el.innerHTML = text ? note('error', text) : '';
  if (text) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
/** 防止连点两次保存 */
export async function once(el, fn) { el.disabled = true; try { await fn(); } finally { el.disabled = false; } }

on({
  chip(el) {
    const input = $('[data-f="note"]', el.closest('.sheet')), parts = split(input.value), i = parts.indexOf(el.dataset.v);
    if (i < 0) parts.push(el.dataset.v); else parts.splice(i, 1);
    input.value = parts.join(t('noteSep')).slice(0, 60);
    el.setAttribute('aria-pressed', i < 0);
  },
});

let entry = null;
export function openEntry(rec = null) {
  const box = (k, label, unit) => `<label class="box"><span>${esc(label)}</span><input data-f="${k}" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${esc(rec?.[k] ?? '')}"><small>${esc(unit)}</small></label>`;
  const { sheet } = openLayer({
    kind: 'tall', label: rec ? L('编辑记录', 'Edit reading') : L('手动录入', 'New reading'),
    html: frame({ title: rec ? L('编辑记录', 'Edit reading') : L('手动录入', 'New reading'), right: [L('保存', 'Save'), 'entry-save'],
      body: `<div class="boxes">${box('sys', L('收缩压', 'Systolic'), 'mmHg')}${box('dia', L('舒张压', 'Diastolic'), 'mmHg')}${box('pulse', L('脉搏', 'Pulse'), L('次/分', 'bpm'))}</div><div class="err"></div>${metaForm(rec?.time ?? Date.now(), rec?.note || '', timeNote(rec?.timeSource))}` }),
  });
  entry = { rec, sheet, time: rec?.time ?? null };
  const f = (k) => $(`[data-f="${k}"]`, sheet);
  for (const k of ['sys', 'dia', 'pulse']) f(k).addEventListener('input', (e) => {
    const v = digits(e.target);
    // 新录入时填满就跳到下一格；舒张压两位数且不可能是三位数开头时也跳
    if (rec) return;
    if (k === 'sys' && v.length === 3) f('dia').focus();
    if (k === 'dia' && (v.length === 3 || (v.length === 2 && +v >= 30))) f('pulse').focus();
  });
  if (!rec) f('sys').focus({ preventScroll: true });
}
on({
  'entry-save': (el) => once(el, async () => {
    const { rec, sheet, time } = entry, r = readReading(sheet, time);
    if (r.error) return showError(sheet, r.error);
    const next = { ...rec, ...r.value, source: rec?.source || 'manual', timeSource: !rec || r.timeChanged ? 'manual' : rec.timeSource };
    // 照片记录：重新对比首次识别结果，更新修正标记
    if (rec?.recognized) {
      const fields = diffFields(rec.recognized, r.value);
      if (fields.length) next.correction = { ...rec.correction, fields, at: rec.correction?.at ?? Date.now(), updatedAt: Date.now() }; else delete next.correction;
    }
    if (!(await commit(() => db.put(next)))) return;
    refresh(); say(L('已保存', 'Saved')); await closeLayer();
  }),
});

// --- 服药 ---
const findSlot = (el) => slotsFor(el.dataset.date, state.meds, state.doses).find((s) => s.id === el.dataset.slot);
let day = null, dose = null;
const dayHtml = () => {
  const now = Date.now(), today = dateKey(now), d = day.date, last = d >= today;
  return `<div class="stepper"><button class="round" data-act="day-go" data-n="-1" aria-label="${L('前一天', 'Previous day')}">${icon('left')}</button><strong aria-live="polite">${esc(`${Fmt.day(d, now)} ${Fmt.wk(slotTime(d))}`)}</strong><button class="round" data-act="day-go" data-n="1" ${last ? 'disabled' : ''} aria-label="${L('后一天', 'Next day')}">${icon('right')}</button></div>
    <section class="card meds">${slotList(slotsFor(d, state.meds, state.doses), now)}</section>${foot(L('当时吃了就点「服用」，再补上时间。', 'If you took it, tap Take and enter the time.'))}`;
};
export const refreshDay = () => { if (day) $('.sheet-body', day.sheet).innerHTML = dayHtml(); };

function openDose(s) {
  const today = dateKey(Date.now()), taken = s.rec?.status !== 'skipped';
  // 今天的默认填现在；补记以前的默认填计划时间，由用户核对后保存
  const time = s.rec?.time ?? (s.date === today ? Date.now() : s.planTime), title = s.rec ? L('服药记录', 'Dose') : L('补记服药', 'Log a dose');
  const { sheet } = openLayer({
    label: title,
    html: frame({ title, right: [L('保存', 'Save'), 'dose-save'],
      body: `<div class="rows">${row([s.name, s.amount].filter(Boolean).join(' '), { sub: `${Fmt.md(s.planTime)} ${Fmt.wk(s.planTime)}`, value: L(`计划 ${s.plan}`, `Planned ${s.plan}`) })}</div>
        ${segmented(L('状态', 'Status'), [['taken', L('已服', 'Taken')], ['skipped', L('跳过', 'Skipped')]], taken ? 'taken' : 'skipped', 'dose-status')}
        <div class="stack when-taken" ${taken ? '' : 'hidden'}><div class="rows"><label class="row"><span class="rt"><span>${L('服药时间', 'Taken at')}</span></span><input type="datetime-local" data-f="time" value="${toLocalInput(time)}" required></label></div>${!s.rec && s.date !== today ? foot(L('默认填计划时间，请改成真正吃药的时间。', 'Filled with the planned time. Change it to when you actually took it.')) : ''}</div>
        <div class="err"></div>${s.rec ? `<button class="btn plain danger" data-act="dose-clear">${L('清除这次记录', 'Clear this entry')}</button>` : ''}` }),
  });
  dose = { s, sheet, taken, time };
}
const doseDone = (msg) => { refresh(); refreshDay(); say(msg); };
on({
  take: (el) => once(el, async () => {
    const s = findSlot(el), now = Date.now();
    if (!s) return;
    // 以前的日子要先确认时间；昨晚刚过零点那次直接记现在
    if (day && s.date !== dateKey(now)) return openDose(s);
    if (await logDose(s, now)) doseDone(L(`已记录 ${hm(now)} 服药`, `Logged at ${hm(now)}`));
  }),
  dose: (el) => { const s = findSlot(el); if (s) openDose(s); },
  'dose-status': (el) => {
    dose.taken = el.dataset.v === 'taken';
    el.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b === el));
    $('.when-taken', dose.sheet).hidden = !dose.taken;
    showError(dose.sheet, '');
  },
  'dose-save': (el) => once(el, async () => {
    const { s, sheet, taken } = dose;
    let time = null;
    if (taken) {
      time = fromLocalInput(field(sheet, 'time'));
      if (!time) return showError(sheet, t('err.doseTime'));
      if (time === fromLocalInput(toLocalInput(dose.time))) time = dose.time; // 没动过，保留秒
      const bad = checkDose(time, s.planTime, Date.now());
      if (bad) return showError(sheet, t(bad === 'far' ? 'err.doseFar' : 'err.doseFuture'));
    }
    if (await logDose(s, time)) { doseDone(L('已保存', 'Saved')); await closeLayer(); }
  }),
  'dose-clear': (el) => once(el, async () => { if (await commit(() => db.doses.remove(dose.s.id))) { doseDone(L('已删除', 'Deleted')); await closeLayer(); } }),
  'med-day': (el) => {
    day = { date: el.dataset.date };
    day.sheet = openLayer({ label: L('用药记录', 'Medication log'), onClose: () => (day = null), html: frame({ title: L('用药记录', 'Medication log'), left: [L('关闭', 'Close'), 'layer-close'], body: dayHtml() }) }).sheet;
  },
  'day-go': (el) => { day.date = addDays(day.date, +el.dataset.n); refreshDay(); $(`[data-act="day-go"][data-n="${el.dataset.n}"]`, day.sheet).focus(); },
});

// --- 药品 ---
let med = null;
const timesHtml = () => med.times.map((at, i) => `<div class="row"><input type="time" data-i="${i}" value="${esc(at)}" required aria-label="${L('服药时间', 'Time')}">${med.times.length > 1 ? `<button class="minus" data-act="time-del" data-i="${i}" aria-label="${esc(L(`删除 ${at}`, `Remove ${at}`))}">${icon('minus')}</button>` : ''}</div>`).join('')
  + (med.times.length < 6 ? `<button class="row med" data-act="time-add">${icon('plus')}${L('添加时间', 'Add time')}</button>` : '');
export function openMed(m = null) {
  med = { m, times: m ? m.times.map((x) => x.at) : ['08:00'] };
  const title = m ? L('编辑药品', 'Edit medication') : L('添加药品', 'Add medication'), f = (k, label, ph) => `<label class="row"><span>${label}</span><input class="grow" data-f="${k}" maxlength="40" enterkeyhint="done" autocomplete="off" placeholder="${ph}" value="${esc(m?.[k] ?? '')}"></label>`;
  med.sheet = openLayer({
    kind: 'tall', label: title,
    html: frame({ title, right: [L('保存', 'Save'), 'med-save'], body: `<div class="err"></div><div class="rows">${f('name', L('药名', 'Name'), L('如：氨氯地平', 'e.g. Amlodipine'))}${f('amount', L('剂量', 'Dose'), L('可选，如：5 mg', 'Optional, e.g. 5 mg'))}</div>
      <section class="group"><h2>${L('每天服药时间', 'Daily times')}</h2><div class="rows" id="times">${timesHtml()}</div></section>${foot(L('网页关掉后不能自己弹通知。保存后可以把这些时间加进系统日历，到点由日历提醒。', 'A web page can’t send notifications once it’s closed. After saving, you can add these times to your calendar, which will alert you.'))}
      ${m ? `<button class="btn plain danger" data-act="med-del">${L('删除药品', 'Delete medication')}</button>` : ''}` }),
  }).sheet;
  $('#times', med.sheet).addEventListener('input', (e) => { med.times[e.target.dataset.i] = e.target.value; });
  if (!m) $('[data-f="name"]', med.sheet).focus({ preventScroll: true });
}
const setTimes = (fn) => { fn(med.times); $('#times', med.sheet).innerHTML = timesHtml(); };
on({
  med: (el) => openMed(state.meds.find((m) => m.id === el.dataset.id)),
  'time-add': () => { const n = nextTime(med.times); if (n) setTimes((x) => x.push(n)); },
  'time-del': (el) => setTimes((x) => x.splice(+el.dataset.i, 1)),
  'med-save': (el) => once(el, async () => {
    const { m, sheet } = med, name = field(sheet, 'name'), times = med.times.filter(Boolean);
    if (!name) return showError(sheet, t('err.medName'));
    if (!times.length) return showError(sheet, t('err.medTime'));
    const id = m?.id ?? db.newId(), next = mergeTimes(m?.times || [], times, id, state.doses, dateKey(Date.now()));
    const changed = next.map((x) => x.at).join() !== (m?.times || []).map((x) => x.at).join();
    if (!(await commit(() => db.meds.put({ ...m, id, name, amount: field(sheet, 'amount'), times: next })))) return;
    refresh(); say(L('已保存', 'Saved'));
    await closeLayer();
    if (changed && calStatus() !== 'done') openCalendar(); // 时间有变，接着问要不要加进日历
  }),
  'med-del': async () => {
    const { m } = med;
    if (!(await ask({ title: L(`删除「${m.name}」？`, `Delete “${m.name}”?`), text: L('以前的服药记录会保留。如果加过日历提醒，还要到日历里删除。', 'Past doses are kept. If you added calendar reminders, delete them in your calendar too.'), ok: L('删除', 'Delete'), danger: true }))) return;
    if (await commit(() => db.meds.remove(m.id))) { refresh(); say(L('已删除', 'Deleted')); await closeLayer(); }
  },
});

// --- 日历提醒 ---
let cal = null;
const calBody = () => `<p class="lead">${t('cal.intro')}</p><div class="rows">${calEvents().map((e) => `<div class="row"><strong class="n19">${e.at}</strong><span class="rv">${esc(e.title)}</span></div>`).join('')}</div>
  <div class="rows">${toggle(t('cal.showNames'), t('cal.showNamesDesc'), 'calNames', prefs.get('calNames', false))}</div>${calStatus() === 'changed' ? note('warn', t('cal.changed')) : ''}
  <button class="btn plain" data-act="cal-add" data-share="1">${t('cal.share')}</button>${foot(t('cal.note1'))}${foot(t('cal.note2'))}`;
export function openCalendar() {
  cal = openLayer({ kind: 'tall', label: t('cal.title'), onClose: () => (cal = null), html: frame({ title: t('cal.title'), left: [L('关闭', 'Close'), 'layer-close'], body: calBody(), foot: `<button class="btn" data-act="cal-add">${icon('plus')}${t('cal.add')}</button>` }) }).sheet;
}
export const refreshCalendar = () => { if (cal) $('.sheet-body', cal).innerHTML = calBody(); };
on({
  calendar: openCalendar,
  'cal-add': async (el) => { await exportCalendar(!!el.dataset.share); refresh(); refreshCalendar(); },
  'cal-gone': async () => { if (await ask({ title: t('cal.dismiss'), ok: L('已删除', 'Yes, deleted'), cancel: L('还没有', 'Not yet') })) { prefs.set('calSig', ''); refresh(); } },
});

// --- 图表样式、分级说明 ---
/** 预览用的示例数据，不是用户自己的 */
const sample = () => {
  const v = [[0, 7.8, 131, 84], [0, 20.7, 126, 80], [1, 8.3, 142, 91], [1, 21.1, 129, 82], [2, 7.5, 133, 84], [3, 7.6, 129, 83], [3, 20.9, 118, 76], [4, 7.7, 136, 86], [4, 21.2, 127, 81], [5, 7.6, 130, 83], [6, 7.7, 128, 82]];
  return { span: C.makeSpan('2026-01-01', '2026-01-07'), today: '', taken: [], missing: [], records: v.map(([d, h, sys, dia]) => ({ id: `${d}-${h}`, sys, dia, time: slotTime(addDays('2026-01-01', d)) + h * 3600e3 })) };
};
const styleHtml = () => {
  const d = sample(), opt = (v, title, sub, draw) => `<button class="card style" role="radio" aria-checked="${state.chart === v}" data-act="set-chart" data-v="${v}"><span class="head"><span><strong>${title}</strong><small>${sub}</small></span>${icon(state.chart === v ? 'ok' : 'circle')}</span>${C.chart(`mini-${v}`, 130, draw)}</button>`;
  return `<div class="stack" role="radiogroup" aria-label="${L('趋势血压图', 'Blood pressure chart')}">${opt('line', L('折线', 'Lines'), L('收缩压和舒张压各一条线，看走势', 'One line each, to follow the trend'), (w) => C.bpLine(w, d, null, true))}${opt('bars', L('压力条', 'Bars'), L('每次测量一根，看是否越过 135/85', 'One bar per reading, to spot 135/85'), (w) => C.bpBars(w, d, true))}</div>`;
};
let styleSheet = null;
on({
  'chart-style': () => {
    const title = L('趋势血压图', 'Blood pressure chart');
    styleSheet = openLayer({ label: title, html: frame({ left: null, right: [L('完成', 'Done'), 'layer-close'], title, body: styleHtml() }) }).sheet;
    C.mount(styleSheet);
  },
  'set-chart': (el) => {
    state.chart = el.dataset.v; prefs.set('v2.chart', state.chart);
    $('.sheet-body', styleSheet).innerHTML = styleHtml(); C.mount(styleSheet); $(`[data-v="${state.chart}"]`, styleSheet).focus();
    refresh();
  },
  levels: () => {
    const title = L('血压分级说明', 'About the grades'), ranges = ['', '< 120/80', '120–139 / 80–89', '140–159 / 90–99', '160–179 / 100–109', '≥ 180/110'];
    openLayer({ label: title, html: frame({ left: null, right: [L('完成', 'Done'), 'layer-close'], title, body: group(L('诊室血压（mmHg）', 'Office blood pressure (mmHg)'), LEVELS.map((l, i) => (i ? row(l.label, { value: ranges[i] }) : '')).join(''))
      + `<p class="lead">${L('家庭自测达到或超过 135/85 提示血压升高，所以图表里用 135/85 作为界线。收缩压和舒张压分属不同级别时，以较高的为准。', 'At home, 135/85 or higher suggests raised blood pressure, so the charts use 135/85 as the line. If systolic and diastolic fall in different grades, the higher one counts.')}</p>${foot(L('参考《中国高血压防治指南（2018 年修订版）》。本应用只用于记录，不构成医疗建议，请遵医嘱。', 'Based on the 2018 Chinese hypertension guideline. This app is for record-keeping only and is not medical advice.'))}` }) });
  },
});
