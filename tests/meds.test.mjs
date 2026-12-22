// 用药计划、服药统计、日历文件：node tests/meds.test.mjs
import assert from 'node:assert/strict';
import { slotsFor, currentSlots, mergeTimes, summarize, lastDoseBefore, reminderTimes, slotTime, addDays, doseId, cleanMed, cleanDose, buildICS } from '../js/meds.js';

const med = { id: 'a', name: '氨氯地平', amount: '5mg', times: [{ at: '08:00', from: '2026-12-20' }, { at: '23:30', from: '2026-12-20' }] };
const dose = (date, plan, status = 'taken', off = 5, m = med) => ({ id: doseId(m.id, date, plan), medId: m.id, name: m.name, amount: m.amount, date, plan, status, time: status === 'taken' ? slotTime(date, plan) + off * 60e3 : null });
const at = (d, h) => slotTime(d, h);

// 生效日期之前没有计划；已有记录与计划合并，不重复
assert.equal(slotsFor('2026-12-19', [med], []).length, 0);
let s = slotsFor('2026-12-21', [med], [dose('2026-12-21', '08:00')]);
assert.deepEqual(s.map((x) => [x.plan, !!x.rec]), [['08:00', true], ['23:30', false]]);
// 删除药品后，当天记录仍在，名称用当时的快照
s = slotsFor('2026-12-21', [], [dose('2026-12-21', '08:00')]);
assert.equal(s[0].name, '氨氯地平');

// 零点后仍能记昨晚 23:30 那一次；6 小时后不再显示；已记录的不显示
assert.deepEqual(currentSlots(at('2026-12-22', '00:10'), [med], []).map((x) => x.date + x.plan), ['2026-12-2123:30', '2026-12-2208:00', '2026-12-2223:30']);
assert.equal(currentSlots(at('2026-12-22', '06:00'), [med], []).length, 2);
assert.equal(currentSlots(at('2026-12-22', '00:10'), [med], [dose('2026-12-21', '23:30')]).length, 2);

// 改时间：保留的沿用生效日期；今天已按旧时间吃过，新时间从明天开始
const T = '2026-12-22';
assert.deepEqual(mergeTimes(med.times, ['23:30', '09:00', '09:00'], 'a', [], T), [{ at: '09:00', from: T }, { at: '23:30', from: '2026-12-20' }]);
assert.equal(mergeTimes(med.times, ['23:30', '09:00'], 'a', [dose(T, '08:00')], T)[0].from, '2026-12-23');

// 统计：20、21 日各两次 + 22 日 08:00 = 5 次应服；23:30 未到不算
const now = at(T, '12:00');
const doses = [dose('2026-12-20', '08:00'), dose('2026-12-21', '08:00', 'skipped')];
assert.deepEqual(summarize(0, now, [med], doses), { taken: 1, skipped: 1, missing: 3 });
assert.deepEqual(summarize(at('2026-12-21', '12:00'), now, [med], doses), { taken: 0, skipped: 0, missing: 2 });

assert.equal(lastDoseBefore(at('2026-12-20', '11:05'), doses).plan, '08:00');
assert.equal(lastDoseBefore(at('2026-12-20', '08:00'), doses), null);   // 还没吃
assert.equal(lastDoseBefore(at('2026-12-21', '09:00'), doses), null);   // 超过 24 小时；跳过的不算

assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.deepEqual(reminderTimes([med, { times: [{ at: '08:00' }, { at: '12:00' }] }]), ['08:00', '12:00', '23:30']);

// 备份校验
assert.equal(cleanMed({ id: 'x', name: 'n', times: [{ at: '25:00', from: T }] }), null);
assert.equal(cleanDose({ ...dose(T, '08:00'), time: 'x' }), null);
assert.deepEqual(Object.keys(cleanDose({ ...dose(T, '08:00'), evil: 1 })).includes('evil'), false);
assert.equal(cleanDose(dose(T, '08:00', 'skipped')).time, null);
assert.equal(cleanMed(null), null); assert.equal(cleanDose(null), null);

// 日历文件
const ics = buildICS({ events: [{ at: '08:00', title: '血压日记, 提醒; a\\b', note: '很长的说明'.repeat(20) }, { at: '23:58', title: 't' }], now });
assert.match(ics, /DTSTART:20261223T080000\r\nDTEND:20261223T080500/);  // 今天 8 点已过 → 明天开始
assert.match(ics, /DTSTART:20261222T235800\r\nDTEND:20261223T000300/);  // 跨零点
assert.match(ics, /SUMMARY:血压日记\\, 提醒\\; a\\\\b\r\n/);
assert.equal((ics.match(/RRULE:FREQ=DAILY/g) || []).length, 2);
assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
assert.ok(!/[^\r]\n/.test(ics));
assert.ok(ics.replace(/\r\n /g, '').includes('很长的说明'.repeat(20)));
// UID：内容没变就不变（重复导入不会多一份），时间或标题变了就换（iOS 会忽略已存在的 UID）
const uids = (events, t = now) => buildICS({ events, now: t }).replace(/\r\n /g, '').match(/UID:.*/g).map((x) => x.trim());
const u = uids([{ at: '08:00', title: '提醒' }])[0];
assert.equal(uids([{ at: '08:00', title: '提醒' }], now + 3 * 86400e3)[0], u);
assert.notEqual(uids([{ at: '08:00', title: '服药：氨氯地平' }])[0], u);
assert.notEqual(uids([{ at: '09:00', title: '提醒' }])[0], u);
console.log('meds: 全部通过');
