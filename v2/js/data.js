/** 数据：与旧版用同一个本地数据库和同一种备份格式 */
import * as db from '../../js/db.js';
import { classify, fmtDate, fmtTime, stats as bpStats } from '../../js/bp.js';
import { cleanMed, cleanDose, dateKey, doseId, reminderTimes, buildICS } from '../../js/meds.js';
import { t } from '../../js/i18n.js';
import { L, VERSION, isIOS, prefs } from './core.js';
import { ask, notice, say } from './layers.js';

export { db };
export const state = {
  records: [], meds: [], doses: [],
  range: prefs.get('v2.range', 7),
  chart: prefs.get('v2.chart', 'line'),
};
export const isEmpty = () => state.records.length + state.meds.length + state.doses.length === 0;
export const over = (r) => r.sys >= 135 || r.dia >= 85;

export async function load() {
  const [records, meds, doses] = await Promise.all([db.getAll(), db.meds.getAll(), db.doses.getAll()]);
  meds.sort((a, b) => a.createdAt - b.createdAt);
  Object.assign(state, { records, meds, doses });
}

export function stats(rs) {
  const s = bpStats(rs);
  return s && { ...s, over: rs.filter(over).length };
}

/** 写入数据；失败时告诉用户，并返回 false */
export async function commit(fn) {
  try { await fn(); } catch (e) {
    console.error(e);
    await notice(L('保存失败', 'Couldn’t save'), L('请检查手机剩余空间后重试。', 'Check the free space on your device and try again.'));
    return false;
  }
  db.requestPersist();
  await load();
  return true;
}

// --- 服药 ---
/** time 为空表示跳过 */
export const logDose = (s, time) => commit(() => db.doses.put({
  id: doseId(s.medId, s.date, s.plan), medId: s.medId, name: s.name, amount: s.amount || '', date: s.date, plan: s.plan,
  status: time == null ? 'skipped' : 'taken', time: time ?? null, createdAt: s.rec?.createdAt,
}));

// --- 识别结果 ---
const KEYS = ['sys', 'dia', 'pulse'];
export const diffFields = (rec, v) => KEYS.filter((k) => (rec?.[k] ?? null) !== (v[k] ?? null));

// --- 导出 ---
async function saveFile(name, blob) {
  const file = new File([blob], name, { type: blob.type });
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  download(name, blob);
  return true;
}
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const none = () => say(L('暂无数据', 'No data yet'));
const today = () => fmtDate(Date.now());

export function exportBackup() {
  if (isEmpty()) return none();
  const { records, meds, doses } = state;
  saveFile(t('file.json', { date: today() }), new Blob([JSON.stringify({ app: 'bp-diary', version: 1, exportedAt: new Date().toISOString(), records, meds, doses })], { type: 'application/json' }));
}
export function exportCSV() {
  if (!state.records.length) return none();
  // 以 = + - @ 开头的备注在 Excel 里会被当成公式
  const q = (s) => `"${String(s ?? '').replace(/^(?=[=+\-@\t])/, "'").replace(/"/g, '""')}"`;
  const lines = [['csv.date', 'csv.time', 'csv.sys', 'csv.dia', 'csv.pulse', 'csv.level', 'csv.note', 'csv.source'].map((k) => q(t(k))).join(',')];
  for (const r of [...state.records].reverse()) lines.push([fmtDate(r.time), fmtTime(r.time), r.sys, r.dia, r.pulse ?? '', q(classify(r.sys, r.dia)?.label), q(r.note), q(r.source === 'photo' ? t('row.photo') : t('csv.manual'))].join(','));
  saveFile(t('file.csv', { date: today() }), new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
}
export const scanned = () => state.records.filter((r) => r.recognized);
export function exportLabels() {
  const list = scanned().reverse();
  if (!list.length) return none();
  const fieldErrors = { sys: 0, dia: 0, pulse: 0 };
  const items = list.map((r) => {
    const corrected = diffFields(r.recognized, r);
    corrected.forEach((k) => fieldErrors[k]++);
    return {
      id: r.id, time: new Date(r.time).toISOString(), truth: { sys: r.sys, dia: r.dia, pulse: r.pulse ?? null }, recognized: r.recognized, corrected,
      correctedAt: r.correction ? new Date(r.correction.updatedAt ?? r.correction.at).toISOString() : null,
      imageKind: r.sample ? 'full' : r.thumb ? 'thumb' : null, image: r.sample || r.thumb || null,
    };
  });
  const summary = { photos: items.length, corrected: items.filter((i) => i.corrected.length).length, fieldErrors };
  saveFile(t('file.labels', { date: today() }), new Blob([JSON.stringify({ app: 'bp-diary', kind: 'labels', version: 1, appVersion: `v${VERSION}`, exportedAt: new Date().toISOString(), summary, items }, null, 1)], { type: 'application/json' }));
}

/** 核对条数后合并；返回是否导入 */
export async function restore(file) {
  const fail = (msg) => notice(L('导入失败', 'Import failed'), msg).then(() => false);
  let data;
  try { data = JSON.parse(await file.text()); } catch { return fail(L('读不出这个文件，请选择血压日记导出的备份。', 'Can’t read this file. Choose a backup exported from BP Diary.')); }
  const list = Array.isArray(data) ? data : data?.records;
  if (!Array.isArray(list)) return fail(t('import.badFormat'));
  const pick = (x, clean) => (Array.isArray(x) ? x.map(clean).filter(Boolean) : []);
  const meds = pick(data.meds, cleanMed), doses = pick(data.doses, cleanDose);
  const records = list.filter((r) => r && Number.isFinite(r.time) && Number.isFinite(r.sys) && Number.isFinite(r.dia));
  if (!records.length && !meds.length && !doses.length) return fail(t('import.none'));
  const yes = await ask({
    title: L('从备份恢复', 'Restore backup'), ok: L('导入', 'Import'),
    text: L(`将导入 ${records.length} 条血压记录、${meds.length} 种药品、${doses.length} 条服药记录。相同的记录会被备份里的覆盖，其余保留。`, `Import ${records.length} readings, ${meds.length} medications and ${doses.length} doses? Matching entries are replaced by the backup; everything else stays.`),
  });
  if (!yes || !(await commit(() => db.importAll({ records, meds, doses })))) return false;
  say(L('已从备份恢复', 'Backup restored'));
  return true;
}

// --- 日历提醒（网页关掉后不能自己弹通知，交给系统日历） ---
export const calEvents = () => reminderTimes(state.meds).map((at) => {
  const names = state.meds.filter((m) => m.times.some((x) => x.at === at)).map((m) => [m.name, m.amount].filter(Boolean).join(' '));
  return { at, title: prefs.get('calNames', false) ? t('cal.eventMeds', { names: names.join(t('noteSep')) }) : t('cal.eventTitle') };
});
const calSig = (events) => events.map((e) => (prefs.get('calNames', false) ? `${e.at} ${e.title}` : e.at)).join('|');
/** 'none' 没加过 / 'done' / 'changed' 计划变了 / 'orphan' 药都删了但日历里还有 / null 没有计划 */
export function calStatus() {
  const saved = prefs.get('calSig', ''), events = calEvents();
  if (!events.length) return saved ? 'orphan' : null;
  return !saved ? 'none' : saved === calSig(events) ? 'done' : 'changed';
}
export const inCalendar = (at) => prefs.get('calSig', '').split('|').some((x) => x.slice(0, 5) === at);
export async function exportCalendar(share) {
  const events = calEvents(), blob = new Blob([buildICS({ events })], { type: 'text/calendar;charset=utf-8' });
  if (share) { if (!(await saveFile(t('cal.file'), blob))) return; } else download(t('cal.file'), blob);
  prefs.set('calSig', calSig(events));
}
export { dateKey };
