/**
 * 用药计划与服药记录（纯逻辑，不碰界面，可在 Node 中测试）
 *
 * 药品 med:  { id, name, amount, times: [{ at: '08:00', from: '2026-12-22' }] }
 *            from：这个时间从哪天开始生效，之前的日子不算“未记录”
 * 服药 dose: { id, medId, name, amount, date, plan, status: 'taken' | 'skipped', time }
 *            name / amount 是记录当时的快照，之后改药名、剂量或删除药品都不影响历史
 *            date + plan 是计划的那一次；time 是实际服药时间（跳过时为 null）
 *            id 由 药品 + 日期 + 计划时间 组成，同一次重复点击只会有一条
 */
const pad = (n) => String(n).padStart(2, '0');
const DAY = 86400e3;
const AT = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const dateKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** 日期 + 'HH:MM' → 本地时间戳 */
export function slotTime(date, at = '00:00') {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = at.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

export const doseId = (medId, date, plan) => `${medId}|${date}|${plan}`;

const bySlot = (a, b) => a.planTime - b.planTime || a.name.localeCompare(b.name);
const makeSlot = (id, medId, name, amount, date, plan, rec) => ({ id, medId, name, amount: amount || '', date, plan, planTime: slotTime(date, plan), rec });

/** 某一天要吃的药：当前计划 + 当天已有的记录（药品后来被删或改了时间也照样列出） */
export function slotsFor(date, meds, doses) {
  const recs = new Map(doses.filter((d) => d.date === date).map((d) => [d.id, d]));
  const out = [];
  for (const m of meds) {
    for (const { at, from } of m.times) {
      const id = doseId(m.id, date, at);
      if (from > date || recs.has(id)) continue;
      out.push(makeSlot(id, m.id, m.name, m.amount, date, at, null));
    }
  }
  for (const r of recs.values()) out.push(makeSlot(r.id, r.medId, r.name, r.amount, date, r.plan, r));
  return out.sort(bySlot);
}

/** 首页要显示的：今天的全部，加上昨晚刚过零点、还没记录的（计划时间后 6 小时内） */
export function currentSlots(now, meds, doses) {
  const today = dateKey(now);
  const late = slotsFor(addDays(today, -1), meds, doses).filter((s) => !s.rec && now - s.planTime < 6 * 3600e3);
  return [...late, ...slotsFor(today, meds, doses)];
}

/**
 * 编辑药品时合并时间：保留的时间沿用原来的生效日期，新加的从今天开始。
 * 如果今天已按旧时间记录过、现在把那个时间换掉，新时间从明天算起，避免今天多出一次。
 */
export function mergeTimes(old, list, medId, doses, today) {
  const keep = new Map(old.map((x) => [x.at, x]));
  const next = [...new Set(list)].sort();
  const replaced = old.some((x) => !next.includes(x.at) && doses.some((d) => d.id === doseId(medId, today, x.at)));
  return next.map((at) => keep.get(at) || { at, from: replaced ? addDays(today, 1) : today });
}

/** 时间范围内按计划应服的次数：已服 / 跳过 / 未记录（只算计划时间已到的） */
export function summarize(since, now, meds, doses) {
  const out = { taken: 0, skipped: 0, missing: 0 };
  const have = new Set();
  for (const d of doses) {
    have.add(d.id);
    if (slotTime(d.date, d.plan) >= since) out[d.status]++;
  }
  const today = dateKey(now);
  for (const m of meds) {
    for (const { at, from } of m.times) {
      const start = since ? dateKey(since) : from;
      for (let date = start > from ? start : from; date <= today; date = addDays(date, 1)) {
        const pt = slotTime(date, at);
        if (pt >= since && pt <= now && !have.has(doseId(m.id, date, at))) out.missing++;
      }
    }
  }
  return out;
}

/** 某个时间点之前 24 小时内最近的一次服药 */
export function lastDoseBefore(t, doses) {
  let best = null;
  for (const d of doses) {
    if (d.status === 'taken' && d.time <= t && t - d.time < DAY && (!best || d.time > best.time)) best = d;
  }
  return best;
}

/** 所有药品的提醒时间，去重排序：同一时间的几种药只响一次 */
export const reminderTimes = (meds) => [...new Set(meds.flatMap((m) => m.times.map((x) => x.at)))].sort();

// ---------------------------------------------------------------------------
// 从备份恢复时的校验：只留认识的字段，格式不对的丢弃
// ---------------------------------------------------------------------------
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const stamps = (x) => ({ createdAt: Number(x.createdAt) || Date.now(), updatedAt: Number(x.updatedAt) || Date.now() });

export function cleanMed(m) {
  const id = str(m?.id, 80), name = str(m?.name, 40);
  const times = Array.isArray(m?.times) ? m.times.filter((x) => AT.test(x?.at) && DATE.test(x?.from)).map(({ at, from }) => ({ at, from })) : [];
  return id && name && times.length ? { id, name, amount: str(m.amount, 40), times, ...stamps(m) } : null;
}

export function cleanDose(d) {
  const medId = str(d?.medId, 80), name = str(d?.name, 40);
  if (!medId || !name || !DATE.test(d.date) || !AT.test(d.plan)) return null;
  if (d.status !== 'skipped' && !(d.status === 'taken' && Number.isFinite(d.time))) return null;
  return {
    id: doseId(medId, d.date, d.plan), medId, name, amount: str(d.amount, 40),
    date: d.date, plan: d.plan, status: d.status, time: d.status === 'taken' ? d.time : null, ...stamps(d),
  };
}

// ---------------------------------------------------------------------------
// 日历文件（iCalendar, RFC 5545）
// ---------------------------------------------------------------------------
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** 每行最多 75 字节，超出折行；按字符切，不会把一个汉字切成两半 */
function fold(line) {
  const enc = new TextEncoder();
  let out = '', len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > 74) { out += '\r\n '; len = 1; }
    out += ch;
    len += n;
  }
  return out;
}

const icsLocal = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
};

/**
 * 标题指纹，写进 UID。iOS 遇到已存在的 UID 会直接忽略（SEQUENCE 更高也不更新，且不报错），
 * 所以标题变了必须换 UID 才加得进去；标题和时间都没变时 UID 不变，重复导入不会出现两份。
 */
const titleKey = (title) => {
  let h = 2166136261;
  for (const c of title) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
};

/**
 * 每个提醒时间一条“每天重复 + 到点响铃”的日程。
 * 时间不带时区，跟着手机当前时区走；UID 由时间和标题决定。
 * @param {{ events: Array<{at:string, title:string, note?:string}>, now?: number }} opt
 */
export function buildICS({ events, now = Date.now() }) {
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BP Diary//Medication Reminder//EN', 'CALSCALE:GREGORIAN'];
  for (const { at, title, note } of events) {
    const today = dateKey(now);
    const first = slotTime(today, at) > now ? slotTime(today, at) : slotTime(addDays(today, 1), at);
    lines.push(
      'BEGIN:VEVENT',
      `UID:bp-diary-med-${at.replace(':', '')}-${titleKey(title)}@bp-diary.local`,
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${Math.floor(now / 60e3)}`,
      `DTSTART:${icsLocal(first)}`,
      `DTEND:${icsLocal(first + 5 * 60e3)}`,
      'RRULE:FREQ=DAILY',
      `SUMMARY:${icsText(title)}`,
      ...(note ? [`DESCRIPTION:${icsText(note)}`] : []),
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0S', `DESCRIPTION:${icsText(title)}`, 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
