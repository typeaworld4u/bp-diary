/** 三个主页面、详情和设置：只负责生成 HTML */
import { classify, LEVELS } from '../../js/bp.js';
import { dateKey, addDays, slotTime, slotsFor, currentSlots, lastDoseBefore } from '../../js/meds.js';
import { getLangPref } from '../../js/i18n.js';
import { L, esc, num, Fmt, hm, icon, more, head, group, row, toggle, segmented, note, foot, prefs, VERSION } from './core.js';
import { state, stats, over, calStatus, inCalendar, scanned, diffFields } from './data.js';
import { missing, punctuality } from './plan.js';
import * as C from './charts.js';

const HOUR = 3600e3;
const legend = (kind, text) => `<span class="lg"><i class="${kind}"></i>${esc(text)}</span>`;
const page = (title, sup, right, body) => `<header class="big"><div>${sup ? `<p>${esc(sup)}</p>` : ''}<h1>${esc(title)}</h1></div>${right}</header>${body}`;
const card = (html, cls = '') => `<section class="card ${cls}">${html}</section>`;

// --- 今天 ---
/** 一次读数的大字展示，首页和详情共用 */
function hero(r, now) {
  const d = lastDoseBefore(r.time, state.doses), big = (k, v, hi) => `<span class="k">${esc(k)}</span><b class="${hi ? 'over' : ''}">${num(v)}</b>`;
  return `<div class="hero"><div class="hero-top"><div>${big(L('收缩压', 'Systolic'), r.sys, r.sys >= 135)}${big(L('舒张压', 'Diastolic'), r.dia, r.dia >= 85)}</div>${C.gauge(r.sys, r.dia)}</div><hr>
    <div class="hero-mid"><div><span class="k">${L('脉搏', 'Pulse')}</span><span class="pulse"><b>${num(r.pulse)}</b> ${L('次/分', 'bpm')}</span></div><div class="lv"><strong>${esc(classify(r.sys, r.dia)?.label)}</strong><span>${esc([Fmt.relative(r.time, now), r.note].filter(Boolean).join(' '))}</span></div></div>
    ${d ? `<hr><div class="hero-dose"><span>${L('测量前上次服药', 'Last dose before')}</span><strong>${esc(Fmt.relative(d.time, now))}</strong></div>` : ''}</div>`;
}

function slotState(s, now) {
  const today = dateKey(now);
  if (s.rec) {
    if (s.rec.status !== 'taken') return L('已跳过', 'Skipped');
    const at = `${dateKey(s.rec.time) === s.date ? '' : `${Fmt.short(s.rec.time)} `}${hm(s.rec.time)}`;
    return L(`${at} 已服`, `Taken ${at}`);
  }
  if (s.date === addDays(today, -1) && now - s.planTime < 6 * HOUR) return L('昨晚的，还没记录', 'Last night, not logged');
  if (s.planTime > now) return inCalendar(s.plan) ? L('到点提醒', 'Reminder on') : L('还没到时间', 'Later today');
  return L('未记录', 'Not logged');
}
/** 某天要吃的药。已记录的点对勾查看或修改 */
export function slotList(slots, now) {
  if (!slots.length) return `<p class="empty">${L('这一天没有用药计划', 'Nothing planned for this day')}</p>`;
  return `<ul class="slots">${slots.map((s) => {
    const at = `data-date="${esc(s.date)}" data-slot="${esc(s.id)}"`, who = `${s.plan} ${s.name}`, st = s.rec?.status;
    return `<li><button class="slot" data-act="dose" ${at}><time>${esc(s.plan)}</time><span><span>${esc(s.name)}${s.amount ? ` <i>${esc(s.amount)}</i>` : ''}</span><small class="${st === 'taken' ? 'med' : ''}">${esc(slotState(s, now))}</small></span></button>${
      s.rec ? `<button class="round ${st === 'taken' ? 'taken' : 'skipped'}" data-act="dose" ${at} aria-label="${esc(L(`修改 ${who}`, `Edit ${who}`))}">${icon(st === 'taken' ? 'check' : 'skip')}</button>`
        : `<button class="take" data-act="take" ${at} aria-label="${esc(L(`服用 ${who}`, `Take ${who}`))}">${L('服用', 'Take')}</button>`}</li>`;
  }).join('')}</ul>`;
}

export function today(now) {
  const key = dateKey(now), r = state.records[0], slots = currentSlots(now, state.meds, state.doses);
  const meds = !state.meds.length && !slots.length
    ? `<button class="card add-med" data-act="med"><span class="round soft">${icon('plus')}</span><span><strong>${L('添加要吃的药', 'Add your medication')}</strong><small>${L('吃完点一下就记好了，也能加日历提醒', 'Log doses with one tap, and add calendar reminders')}</small></span></button>`
    : card(head(L('用药', 'Medication'), more(L('补记', 'Past days'), 'med-day', `data-date="${addDays(key, -1)}"`)) + slotList(slots, now), 'meds');
  return page(L('今天', 'Today'), `${Fmt.md(now)} ${Fmt.wk(now)}`, `<button class="round" data-act="go" data-to="settings" aria-label="${L('设置', 'Settings')}">${icon('sliders')}</button>`,
    (r ? `<button class="card" data-act="go" data-to="r/${esc(r.id)}">${hero(r, now)}</button>`
      : card(`<h2>${L('还没有血压记录', 'No readings yet')}</h2><p class="sub">${L('点右下角的相机，拍一下血压计。', 'Tap the camera at the bottom right to scan your monitor.')}</p>`)) + meds + week(now, key));
}
function week(now, today) {
  const first = addDays(today, -6), records = state.records.filter((r) => r.time >= slotTime(first)), s = stats(records);
  if (!s) return '';
  const slots = Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((k) => [k, slotsFor(k, state.meds, state.doses)])), all = Object.values(slots).flat();
  return card(`${head(L('近 7 天', 'Last 7 days'), more(L('趋势', 'Trends'), 'week'))}
    <p class="avg"><b>${s.sys}/${s.dia}</b> ${esc(L(`平均，${s.pulse ? `脉搏 ${s.pulse}，` : ''}共 ${s.count} 次`, `avg${s.pulse ? `, pulse ${s.pulse}` : ''}, ${s.count} total`))}</p>
    ${C.chart('week', 208, (w) => C.weekChart(w, { records, slots, today, now }))}
    <p class="legend">${s.over ? legend('bar red', L(`${s.over} 次达到或超过 135/85`, `${s.over} at or above 135/85`)) : legend('bar', L('都低于 135/85', 'All below 135/85'))}${all.some((x) => x.rec?.status === 'taken') ? legend('dot', L('已服', 'Taken')) : ''}${all.some((x) => !x.rec && x.planTime <= now) ? legend('ring', L('未记录', 'Not logged')) : ''}</p>`);
}

/** 什么数据都没有时 */
export const welcome = () => `<div class="welcome">${C.monitor()}<div><h1>${L('拍一下血压计，<br>读数就记好了', 'Snap your monitor,<br>and it’s logged')}</h1>
  <p>${L('自动认出收缩压、舒张压和脉搏，并以拍摄时间作为测量时间。数据只留在这台设备里。', 'Systolic, diastolic and pulse are read automatically, using the time the photo was taken. Your data stays on this device.')}</p></div>
  <div class="btns"><button class="btn" data-act="camera">${icon('camera')}${L('拍照识别', 'Scan monitor')}</button><button class="btn plain" data-act="entry">${L('手动录入', 'Enter manually')}</button><button class="link" data-act="restore">${L('从备份恢复', 'Restore a backup')}</button></div></div>`;

// --- 记录 ---
export function records(now) {
  const days = [];
  for (const r of state.records) { const k = dateKey(r.time); if (days.at(-1)?.key === k) days.at(-1).list.push(r); else days.push({ key: k, list: [r] }); }
  const taken = {};
  for (const d of state.doses) if (d.status === 'taken') (taken[d.date] ||= []).push(d.time);
  const item = (r) => `<button class="rec" data-act="go" data-to="r/${esc(r.id)}"><span class="when"><time>${hm(r.time)}</time>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>${C.hbar(r.sys, r.dia)}<span class="val"><b class="${over(r) ? 'over' : ''}">${num(r.sys)}/${num(r.dia)}</b>${r.pulse ? `<small>${L('脉搏', 'Pulse')} <b>${num(r.pulse)}</b></small>` : ''}</span></button>`;
  const body = days.map((d, i) => {
    const t = slotTime(d.key), ds = (taken[d.key] || []).sort((a, b) => a - b), month = i && days[i - 1].key.slice(0, 7) !== d.key.slice(0, 7);
    return `${month ? `<h2 class="month">${esc(Fmt.month(t))}</h2>` : ''}<section class="day"><h3><span><strong>${esc(Fmt.day(d.key, now))}</strong> ${esc(Fmt.wk(t))}</span>${ds.length ? `<span class="ds">${L('服药', 'Meds')} <b>${ds.map((x) => hm(x)).join('&ensp;')}</b></span>` : ''}</h3><div class="rows">${d.list.map(item).join('')}</div></section>`;
  }).join('');
  return page(L('记录', 'Records'), '', days.length ? `<span class="sub">${esc(Fmt.month(slotTime(days[0].key)))}</span>` : '',
    days.length ? `<p class="legend out">${legend('bar red', L('达到或超过 135/85', 'At or above 135/85'))}<span>${L('虚线：85 和 135', 'Dotted lines: 85 and 135')}</span></p>${body}` : `<p class="sub pad">${L('还没有血压记录。点右下角的相机拍一下血压计。', 'No readings yet. Tap the camera to scan your monitor.')}</p>`);
}

// --- 趋势 ---
export function trendData(now) {
  const today = dateKey(now), taken = state.doses.filter((d) => d.status === 'taken');
  const oldest = [state.records.length ? dateKey(state.records.at(-1).time) : today, ...taken.map((d) => d.date)].reduce((a, b) => (a < b ? a : b));
  const wk = addDays(today, -6), first = state.range > 0 ? addDays(today, 1 - state.range) : oldest < wk ? oldest : wk, span = C.makeSpan(first, today);
  const d = { span, today, records: state.records.filter((r) => r.time >= span.start && r.time < span.end).reverse(), taken: taken.filter((x) => x.date >= first).sort((a, b) => a.time - b.time), missing: missing(first, now, state.meds, state.doses) };
  d.showsMissing = d.missing.length > 0 && d.taken.length + d.missing.length <= 60;
  return d;
}
/** 图上方的说明：选中的读数，以及测量前最近一次服药 */
export function selection(r, value) {
  const d = lastDoseBefore(r.time, state.doses), gap = d && Fmt.duration(Math.floor((r.time - d.time) / 60e3));
  return `<span><small>${esc(Fmt.mdt(r.time))}</small><strong>${esc(value)}</strong></span><span>${d ? `<small>${hm(d.time)} ${esc(d.name)}</small><strong class="med">${esc(L(`服药后 ${gap}`, `${gap} after dose`))}</strong>` : `<small>${L('之前 24 小时没有服药记录', 'No dose logged in the 24 h before')}</small>`}</span>`;
}
export function trends(d) {
  const st = stats(d.records), hasMeds = state.meds.length > 0 || d.taken.length > 0, line = state.chart === 'line', per = C.perColumn(d.span.days);
  const stat = (k, v, u = '') => `<div><dt>${esc(k)}</dt><dd>${v}<small>${esc(u)}</small></dd></div>`;
  const half = (k, h, a) => (a ? `<div class="half"><span>${k}<small>${h}</small></span>${C.hbar(a.sys, a.dia)}<span class="val"><b class="${over(a) ? 'over' : ''}">${a.sys}/${a.dia}</b><small>${L(`${a.n} 次`, `${a.n}×`)}</small></span></div>` : '');
  const lost = d.showsMissing ? legend('ring', L('未记录', 'Not logged')) : '', from = Fmt.md(d.span.start), to = Fmt.md(slotTime(d.today));
  const bp = st && card(`<div class="avg-top"><small>${esc(L(`${from}至${to}平均`, `Average, ${from} – ${to}`))}</small><p><b>${st.sys}/${st.dia}</b>${st.pulse ? `<span>${L('脉搏', 'Pulse')} <b>${st.pulse}</b></span>` : ''}</p></div>
    ${line ? '<div class="picked" data-pick="bp"></div>' : ''}
    ${C.chart('bp', line ? 292 : 286, (w) => (line ? C.bpLine(w, d, picked(d.records)) : C.bpBars(w, d)))}
    <p class="legend">${line ? legend('dot red', L('达到或超过 135/85', 'At or above 135/85')) : legend('bar', L('低于 135/85', 'Below 135/85')) + legend('bar red', L('达到或超过', 'At or above'))}${hasMeds ? legend(d.span.week ? 'dot' : 'vline', L('已服', 'Taken')) + lost : ''}${!line && per ? `<span>${per === 1 ? L('每列是一天的最高到最低', 'Each column spans one day') : L(`每列是 ${per} 天的最高到最低`, `Each column spans ${per} days`)}</span>` : ''}</p>
    <hr><dl class="stats">${stat(L('收缩压范围', 'Systolic range'), `${st.sysMin}–${st.sysMax}`)}${stat(L('舒张压范围', 'Diastolic range'), `${st.diaMin}–${st.diaMax}`)}${stat(L('测量', 'Readings'), st.count, L(' 次', ''))}${stat('≥135/85', st.over, L(` 次，占 ${st.overRate}%`, ` (${st.overRate}%)`))}</dl>`);
  const compare = st && (st.morning || st.evening) && card(head(L('早晚对比', 'Morning and evening')) + `<div>${half(L('晨间', 'Morning'), L('4–12 点', '4 am–noon'), st.morning)}${half(L('晚间', 'Evening'), L('18 点后', 'after 6 pm'), st.evening)}</div>`);
  const pulse = st?.pulse && card(`${head(L('脉搏与服药', 'Pulse and doses'), `<span class="sub">${L('平均', 'Avg')} <b class="n19">${st.pulse}</b> ${L('次/分', 'bpm')}</span>`)}<div class="picked" data-pick="pulse"></div>
    ${C.chart('pulse', 174, (w) => C.pulseChart(w, d, picked(d.records.filter((r) => r.pulse))))}<p class="legend">${legend('line', L('脉搏', 'Pulse'))}${d.taken.length ? legend('vline', L('实际服药', 'Dose taken')) : ''}${lost}</p>`);
  const skipped = state.doses.filter((x) => x.status === 'skipped' && x.date >= d.span.first).length, miss = d.missing.length;
  const doses = hasMeds && card(`${head(L('服药时间', 'Dose times'), more(L('明细', 'Details'), 'med-day', `data-date="${d.today}"`))}${d.taken.length ? '' : `<p class="sub">${L('这段时间没有服药记录', 'No doses logged in this period')}</p>`}
    ${punctuality(d.taken).map((p) => `<div class="delay"><p><span><strong>${p.plan}</strong> ${esc(p.names.join(L('、', ', ')))}</span><span>${L('平均', 'Avg')} <strong class="med">${p.averageAt}</strong>${L(' 服用', '')}</span></p>${C.chart(`delay-${p.plan}`, 100, (w) => C.delayChart(w, p, d))}</div>`).join('')}
    <p class="sub">${L(`已服 ${d.taken.length} 次，跳过 ${skipped} 次，未记录 ${miss} 次。${miss ? '未记录不等于漏服，可以补记。' : ''}`, `Taken ${d.taken.length}, skipped ${skipped}, not logged ${miss}.${miss ? ' Not logged doesn’t mean missed; you can fill it in.' : ''}`)}</p>`);
  const levels = st && card(head(L('分级', 'Grades')) + LEVELS.map((l, i) => { const n = d.records.filter((r) => classify(r.sys, r.dia) === l).length; return n ? `<div class="grade"><span>${esc(l.label)}</span><span class="meter"><i class="${i >= 3 ? 'over' : ''}" style="width:max(12px, ${(n / st.count) * 100}%)"></i></span><b>${L(`${n} 次`, n)}</b></div>` : ''; }).join('')
    + `<p class="sub s14">${L('参考《中国高血压防治指南》，仅供参考，不构成医疗建议。', 'Based on the Chinese hypertension guideline. For reference only, not medical advice.')}</p>`);
  return page(L('趋势', 'Trends'), '', '', segmented(L('时间范围', 'Period'), [[7, L('7天', '7D')], [30, L('30天', '30D')], [90, L('90天', '90D')], [0, L('全部', 'All')]], state.range, 'range')
    + [bp || card(`<h2>${L('这段时间没有测量', 'No readings in this period')}</h2><p class="sub">${L('换个更长的范围，或者先记几次。', 'Pick a longer range, or add a few readings.')}</p>`), compare, pulse, doses, levels].filter(Boolean).join(''));
}
/** 图上选中的那次测量；没选过时是最近一次 */
let pick = null;
export const setPick = (id) => (pick = id);
export const picked = (rs) => (rs.some((r) => r.id === pick) ? pick : rs.at(-1)?.id);

// --- 详情 ---
export const timeNote = (s) => ({
  exif: L('来自照片拍摄时间', 'From the photo'), camera: L('拍照时间', 'Time you took the photo'),
  file: L('照片没有拍摄时间，用的是文件时间，请核对', 'No capture time; file time used, please check'), now: L('照片没有拍摄时间，请核对', 'No capture time in the photo, please check'),
})[s] || '';
const nav = (title, right = '') => `<header class="nav"><button class="round" data-act="back" aria-label="${L('返回', 'Back')}">${icon('left')}</button><h1>${esc(title)}</h1>${right || '<span></span>'}</header>`;
export function detail(r, now) {
  const g = r.recognized, v = (x) => esc(num(x)), names = { sys: L('收缩压', 'systolic'), dia: L('舒张压', 'diastolic'), pulse: L('脉搏', 'pulse') };
  const fixed = g && g.sys != null ? diffFields(g, r).map((k) => (r[k] ? L(`${names[k]}由你改为 ${num(r[k])}`, `You changed ${names[k]} to ${num(r[k])}`) : L('脉搏由你清空', 'You cleared the pulse'))) : [];
  const read = !g ? '' : g.sys == null && g.dia == null ? L('没能认出读数，由你填写', 'Couldn’t be read; entered by you') : L(`识别为 ${v(g.sys)}/${v(g.dia)}，脉搏 ${v(g.pulse)}`, `Read as ${v(g.sys)}/${v(g.dia)}, pulse ${v(g.pulse)}`);
  const thumb = /^data:image\//.test(r.thumb) ? `<img src="${esc(r.thumb)}" alt="${L('原始照片', 'Original photo')}">` : '';
  return nav(`${Fmt.md(r.time)} ${Fmt.wk(r.time)}`, `<span class="menu-wrap"><button class="round" data-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="${L('编辑或删除', 'Edit or delete')}">${icon('more')}</button><span class="menu" role="menu" hidden><button role="menuitem" data-act="entry" data-id="${esc(r.id)}">${L('编辑', 'Edit')}${icon('pencil')}</button><button role="menuitem" class="danger" data-act="delete" data-id="${esc(r.id)}">${L('删除', 'Delete')}${icon('trash')}</button></span></span>`)
    + card(hero(r, now)) + (r.source === 'photo' ? card(`<div class="from">${thumb}<div><strong>${L('照片识别', 'From photo')}</strong><span>${read}</span>${fixed.map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>`) : '')
    + group('', row(L('测量时间', 'Measured at'), { value: Fmt.mdt(r.time), sub: timeNote(r.timeSource), cls: 'info' }) + (r.source === 'photo' ? '' : row(L('来源', 'Source'), { value: L('手动录入', 'Manual entry'), cls: 'info' })) + (r.note ? row(L('备注', 'Note'), { value: r.note, cls: 'info' }) : ''))
    + foot(L('在家自测达到或超过 135/85 提示血压升高。仅供参考，请遵医嘱。', 'Home readings of 135/85 or higher suggest raised blood pressure. For reference only; follow your doctor’s advice.'));
}

// --- 设置 ---
export const calText = () => ({ none: L('尚未添加', 'Not added yet'), done: L('已导出', 'Exported'), changed: L('需要更新', 'Needs update') })[calStatus()] || '';
export function settings() {
  const photos = scanned(), fixed = photos.filter((r) => diffFields(r.recognized, r).length).length, cal = calStatus(), pref = getLangPref();
  const add = `<button class="row med" data-act="med">${icon('plus')}${L('添加药品', 'Add medication')}</button>`;
  return nav('') + `<h1 class="title">${L('设置', 'Settings')}</h1>`
    + (cal === 'changed' ? card(note('warn', L('服药时间改过，日历里的提醒还是旧的。', 'Your medication times changed, but the calendar still has the old reminders.')) + `<button class="btn" data-act="calendar">${L('更新日历提醒', 'Update calendar')}</button>`) : '')
    + group(L('用药提醒', 'Medication reminders'), state.meds.map((m) => row([m.name, m.amount].filter(Boolean).join(' '), { value: m.times.map((x) => x.at).join(' '), act: 'med', data: `data-id="${esc(m.id)}"` })).join('') + add
      + (cal === 'orphan' ? row(L('日历里还有旧提醒', 'Old reminders remain'), { sub: L('请到系统日历里删除，删完点这里', 'Delete them in your calendar, then tap here'), act: 'cal-gone' }) : cal ? row(L('日历提醒', 'Calendar reminders'), { value: calText(), sub: L('网页关掉后，由系统日历到点提醒', 'Your calendar alerts you when this page is closed'), act: 'calendar' }) : ''))
    + group(L('数据', 'Data'), row(L('备份', 'Back up'), { sub: L('把记录、照片和用药存成一个文件', 'Save records, photos and medication to one file'), act: 'backup' }) + row(L('从备份恢复', 'Restore backup'), { sub: L('iOS 版的备份也能用', 'Works with iOS app backups too'), act: 'restore' }) + row(L('导出 CSV', 'Export CSV'), { act: 'csv' }) + row(L('清空数据', 'Delete all data'), { act: 'clear', cls: 'danger' }))
    + group(L('拍照识别', 'Scanning'), toggle(L('显示识别过程', 'Show recognition details'), L('在确认页看到程序认出的数字框', 'See the detected digits when reviewing'), 'debug', prefs.get('debug', false)) + row(L('导出识别标注', 'Export recognition labels'), { sub: L(`${photos.length} 条照片记录，${fixed} 条改过`, `${photos.length} scanned, ${fixed} corrected`), act: 'labels' }))
    + group(L('图表', 'Charts'), row(L('趋势血压图', 'Blood pressure chart'), { value: state.chart === 'line' ? L('折线', 'Lines') : L('压力条', 'Bars'), act: 'chart-style' }))
    + group(L('通用', 'General'), `<label class="row"><span class="rt"><span>${L('语言', 'Language')}</span></span><select data-lang>${[['auto', L('跟随系统', 'System')], ['zh', '中文'], ['en', 'English']].map(([v, s]) => `<option value="${v}" ${v === pref ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`
      + row(L('血压分级说明', 'About the grades'), { act: 'levels' }) + `<a class="row" href="https://github.com/typeaworld4u/bp-diary" target="_blank" rel="noopener"><span class="rt"><span>${L('源代码', 'Source code')}</span></span><span class="rv">AGPL-3.0</span>${icon('right', 'chev')}</a>` + row(L('版本', 'Version'), { value: VERSION }))
    + foot(L('所有数据只保存在这台设备的浏览器里，不会上传。建议添加到主屏幕使用，并定期备份。', 'All data stays in this browser on this device and is never uploaded. Add the app to your Home Screen and back up regularly.'));
}
