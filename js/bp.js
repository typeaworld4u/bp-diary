/**
 * 血压分级与格式化工具
 * 分级参考《中国高血压防治指南（2018 年修订版）》诊室血压分类；
 * 家庭自测血压的高血压诊断界值为 ≥135/85 mmHg。仅供参考，不构成医疗建议。
 */
import { t, locale, lang } from './i18n.js';

const level = (key, tone) => ({ key, tone, get label() { return t('level.' + key); } });
export const LEVELS = [
  level('low', 'info'),
  level('normal', 'good'),
  level('elevated', 'warning'),
  level('h1', 'serious'),
  level('h2', 'critical'),
  level('h3', 'critical'),
];

export function classify(sys, dia) {
  if (!sys || !dia) return null;
  const rank = (s, d) => {
    if (s >= 180 || d >= 110) return 5;
    if (s >= 160 || d >= 100) return 4;
    if (s >= 140 || d >= 90) return 3;
    if (s >= 120 || d >= 80) return 2;
    return 1;
  };
  const r = rank(sys, dia);
  if (r === 1 && (sys < 90 || dia < 60)) return LEVELS[0];
  return LEVELS[r];
}

const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fmtTime(t) {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDateTime(t) {
  return `${fmtDate(t)} ${fmtTime(t)}`;
}

/** 友好的日期标题：今天 · 周二 / 12月1日 · 周日 ；Today · Tue / Dec 1 · Sun */
export function dayTitle(t0) {
  const d = new Date(t0);
  const today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  const wk = new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(d);
  const sameYear = d.getFullYear() === today.getFullYear();
  const date = diff === 0 ? t('today') : diff === 1 ? t('yesterday')
    : new Intl.DateTimeFormat(locale(), sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
  return `${date} · ${wk}`;
}

/** 短日期（不含星期）：今天 / 12月1日 / Dec 1 */
export function dayShort(t0) {
  return dayTitle(t0).split(' · ')[0];
}

/** 图表 x 轴用：12/1 或 1 Dec 风格保持简短 */
export function fmtMonthDay(t0) {
  const d = new Date(t0);
  return lang === 'zh' ? `${d.getMonth() + 1}/${d.getDate()}` : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
}

/** Date → <input type="datetime-local"> 的值（本地时间） */
export function toLocalInput(t) {
  const d = new Date(t);
  return `${fmtDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}

/** 时段：晨间 4–12 点，晚间 18–4 点 */
export function period(t) {
  const h = new Date(t).getHours();
  if (h >= 4 && h < 12) return 'morning';
  if (h >= 18 || h < 4) return 'evening';
  return 'day';
}

export function stats(records) {
  if (!records.length) return null;
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const sys = records.map((r) => r.sys), dia = records.map((r) => r.dia);
  const pulse = records.map((r) => r.pulse).filter(Boolean);
  const morning = records.filter((r) => period(r.time) === 'morning');
  const evening = records.filter((r) => period(r.time) === 'evening');
  const over = records.filter((r) => r.sys >= 135 || r.dia >= 85).length;
  return {
    count: records.length,
    sys: avg(sys), dia: avg(dia), pulse: avg(pulse),
    sysMax: Math.max(...sys), sysMin: Math.min(...sys),
    diaMax: Math.max(...dia), diaMin: Math.min(...dia),
    morning: morning.length ? { sys: avg(morning.map((r) => r.sys)), dia: avg(morning.map((r) => r.dia)), n: morning.length } : null,
    evening: evening.length ? { sys: avg(evening.map((r) => r.sys)), dia: avg(evening.map((r) => r.dia)), n: evening.length } : null,
    overRate: Math.round((over / records.length) * 100),
  };
}
