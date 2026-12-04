// 把 App 导出的识别标注数据（设置 → 导出识别标注数据）导入为真实照片回归样本：
//   node tests/import-labels.mjs ~/Downloads/bp-diary-labels_2026-12-04.json [--all]
// 默认只导入人工修正过、且带清晰照片（imageKind = full）的记录；--all 同时导入缩略图样本。
// 照片写入 tests/real/label-<id>.jpg，正确读数写入 tests/real/truth.json（已存在的不覆盖）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [file, ...flags] = process.argv.slice(2);
if (!file) { console.error('用法: node tests/import-labels.mjs <labels.json> [--all]'); process.exit(1); }
const all = flags.includes('--all');
const dir = join(dirname(fileURLToPath(import.meta.url)), 'real');
mkdirSync(dir, { recursive: true });
const truthPath = join(dir, 'truth.json');
const truth = existsSync(truthPath) ? JSON.parse(readFileSync(truthPath, 'utf8')) : {};

const data = JSON.parse(readFileSync(file, 'utf8'));
if (data.kind !== 'labels' || !Array.isArray(data.items)) { console.error('不是识别标注数据文件'); process.exit(1); }

let added = 0, skipped = 0;
for (const it of data.items) {
  const wanted = all ? it.image : it.corrected.length && it.imageKind === 'full';
  if (!wanted) { skipped++; continue; }
  const name = `label-${it.id}.jpg`;
  if (truth[name]) { skipped++; continue; }
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(it.image || '');
  if (!m) { skipped++; continue; }
  writeFileSync(join(dir, name), Buffer.from(m[1], 'base64'));
  truth[name] = [it.truth.sys, it.truth.dia, it.truth.pulse];
  const was = it.recognized;
  console.log(`${name}  识别 ${was.sys}/${was.dia}/${was.pulse} → 正确 ${it.truth.sys}/${it.truth.dia}/${it.truth.pulse}  (${it.corrected.join(',') || '无修正'})`);
  added++;
}
writeFileSync(truthPath, JSON.stringify(truth, null, 2) + '\n');
const s = data.summary;
console.log(`\n共 ${s.photos} 条拍照记录，${s.corrected} 条修正（收缩压 ${s.fieldErrors.sys} / 舒张压 ${s.fieldErrors.dia} / 脉搏 ${s.fieldErrors.pulse}）`);
console.log(`导入 ${added} 张，跳过 ${skipped} 张。运行 node tests/real.test.mjs 查看结果。`);
