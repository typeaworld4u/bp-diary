/** 趋势页要用的用药统计（纯逻辑，可在 Node 中测试）。计划、打卡的基础规则在 ../../js/meds.js */
import { dateKey, addDays, slotTime, doseId } from '../../js/meds.js';

/** 计划时间已到、但没有记录的那些次；since（含）是日期，为空表示全部 */
export function missing(since, now, meds, doses) {
  const have = new Set(doses.map((d) => d.id)), today = dateKey(now), out = [];
  for (const m of meds) for (const { at, from } of m.times) {
    for (let date = since > from ? since : from; date <= today; date = addDays(date, 1)) {
      const id = doseId(m.id, date, at), planTime = slotTime(date, at);
      if (!have.has(id) && planTime <= now) out.push({ id, medId: m.id, name: m.name, date, plan: at, planTime });
    }
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
/** 每个计划时间的实际服药情况：晚了多少分钟（提前为负） */
export function punctuality(taken) {
  const by = new Map();
  for (const d of taken) by.set(d.plan, [...(by.get(d.plan) || []), d]);
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([plan, ds]) => {
    const late = [...ds].sort((a, b) => a.time - b.time).map((dose) => ({ dose, minutes: Math.floor((dose.time - slotTime(dose.date, plan)) / 60e3) }));
    const avg = Math.round(late.reduce((s, x) => s + x.minutes, 0) / late.length);
    const [h, m] = plan.split(':').map(Number), at = (h * 60 + m + avg + 2 * 1440) % 1440;
    return { plan, late, names: [...new Set([...ds].reverse().map((d) => d.name))], averageAt: `${pad(Math.floor(at / 60))}:${pad(at % 60)}` };
  });
}

/** 实际服药时间是否可以保存：返回 'future' / 'far' / null */
export const checkDose = (time, planTime, now) => (time > now ? 'future' : Math.abs(time - planTime) > 86400e3 ? 'far' : null);
export const nextTime = (times) => ['20:00', '12:00', '08:00', '22:00', '16:00', '06:00'].find((x) => !times.includes(x)) || null;
