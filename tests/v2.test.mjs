// v2 趋势页的用药统计；并检查离线清单没有漏文件：node tests/v2.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { missing, punctuality, checkDose, nextTime } from '../v2/js/plan.js';
import { slotTime, doseId } from '../js/meds.js';

const med = { id: 'a', name: '氨氯地平', times: [{ at: '08:00', from: '2026-12-20' }, { at: '20:00', from: '2026-12-22' }] };
const dose = (date, plan, off, name = med.name) => ({ id: doseId('a', date, plan), medId: 'a', name, date, plan, status: 'taken', time: slotTime(date, plan) + off * 60e3 });
const now = slotTime('2026-12-22', '12:00');

// 没到时间的、生效日期之前的、已记录或已跳过的，都不算未记录
assert.deepEqual(missing('2026-12-01', now, [med], [dose('2026-12-21', '08:00', 3)]).map((x) => x.date + x.plan), ['2026-12-2008:00', '2026-12-2208:00']);
assert.equal(missing('2026-12-22', now, [med], [{ ...dose('2026-12-22', '08:00', 0), status: 'skipped', time: null }]).length, 0);

// 平均时间；提前为负；跨零点
const [p] = punctuality([dose('2026-12-20', '08:00', 10), dose('2026-12-21', '08:00', -4), dose('2026-12-22', '08:00', 30, 'B')]);
assert.deepEqual([p.plan, p.averageAt, p.late.map((x) => x.minutes), p.names], ['08:00', '08:12', [10, -4, 30], ['B', '氨氯地平']]);
assert.equal(punctuality([dose('2026-12-20', '23:50', 30)])[0].averageAt, '00:20');
assert.equal(punctuality([]).length, 0);

assert.equal(checkDose(now + 1, now, now), 'future');
assert.equal(checkDose(now - 25 * 3600e3, now, now), 'far');
assert.equal(checkDose(now - 60e3, now, now), null);
assert.equal(nextTime(['08:00']), '20:00');
assert.equal(nextTime(['20:00', '12:00', '08:00', '22:00', '16:00', '06:00']), null);

// v2 的每个文件都要在 Service Worker 的缓存清单里，否则断网打不开
const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
for (const f of readdirSync(new URL('v2/', root), { recursive: true, withFileTypes: true })) {
  if (!f.isFile() || f.name.startsWith('.')) continue;
  const path = `./${(f.parentPath ?? f.path).slice(decodeURIComponent(root.pathname).length).replace(/\/$/, '')}/${f.name}`;
  assert.ok(sw.includes(`'${path}'`), `sw.js 缺少 ${path}`);
}
console.log('v2 测试通过');
