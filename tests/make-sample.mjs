// 生成带 EXIF 拍摄时间的测试照片（模拟 iPhone 拍摄的 JPEG），并验证 EXIF 读取。
// 运行: node tests/make-sample.mjs   （需要 macOS 自带的 sips 把 PNG 转 JPEG）
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderDisplay } from './synth.mjs';
import { encodePNG } from './png.mjs';
import { readPhotoTime } from '../js/exif.js';

function exifSegment(dateStr, offset) {
  // 小端 TIFF：IFD0 { ExifIFDPointer } → ExifIFD { DateTimeOriginal, OffsetTimeOriginal }
  const dt = Buffer.from(dateStr + '\0', 'ascii'); // 20 字节
  const off = Buffer.from(offset + '\0', 'ascii'); // 7 字节
  const ifd0At = 8, ifd0Size = 2 + 12 + 4;
  const exifAt = ifd0At + ifd0Size, exifSize = 2 + 12 * 2 + 4;
  const dataAt = exifAt + exifSize;
  const tiff = Buffer.alloc(dataAt + dt.length + off.length);
  tiff.write('II', 0); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(ifd0At, 4);
  tiff.writeUInt16LE(1, ifd0At);
  tiff.writeUInt16LE(0x8769, ifd0At + 2); tiff.writeUInt16LE(4, ifd0At + 4); tiff.writeUInt32LE(1, ifd0At + 6); tiff.writeUInt32LE(exifAt, ifd0At + 10);
  tiff.writeUInt32LE(0, ifd0At + 14);
  tiff.writeUInt16LE(2, exifAt);
  let e = exifAt + 2;
  tiff.writeUInt16LE(0x9003, e); tiff.writeUInt16LE(2, e + 2); tiff.writeUInt32LE(dt.length, e + 4); tiff.writeUInt32LE(dataAt, e + 8);
  e += 12;
  tiff.writeUInt16LE(0x9011, e); tiff.writeUInt16LE(2, e + 2); tiff.writeUInt32LE(off.length, e + 4); tiff.writeUInt32LE(dataAt + dt.length, e + 8);
  tiff.writeUInt32LE(0, e + 12);
  dt.copy(tiff, dataAt); off.copy(tiff, dataAt + dt.length);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

const dir = new URL('./out/', import.meta.url);
mkdirSync(dir, { recursive: true });
const samples = [
  { name: 'sample-1', sys: 132, dia: 86, pulse: 72, date: '2026:11:28 07:42:15', offset: '+08:00', slant: 0.12 },
  { name: 'sample-2', sys: 118, dia: 76, pulse: 65, date: '2026:11:29 21:05:40', offset: '+08:00', slant: 0.08, ghost: 0.1 },
  { name: 'sample-3', sys: 145, dia: 92, pulse: 81, date: '2026:11:30 08:10:02', offset: '+08:00', slant: 0.0, inverse: true },
];
for (const s of samples) {
  const img = renderDisplay({ ...s, seed: s.sys, W: 1200, H: 1600, noise: 6, rotDeg: 1.5 });
  const png = fileURLToPath(new URL(`${s.name}.png`, dir));
  const jpg = fileURLToPath(new URL(`${s.name}.jpg`, dir));
  writeFileSync(png, encodePNG(img));
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', png, '--out', jpg], { stdio: 'ignore' });
  const buf = readFileSync(jpg);
  const withExif = Buffer.concat([buf.subarray(0, 2), exifSegment(s.date, s.offset), buf.subarray(2)]);
  writeFileSync(jpg, withExif);
  const t = await readPhotoTime(new File([withExif], `${s.name}.jpg`, { type: 'image/jpeg' }));
  console.log(s.name, 'EXIF →', t.source, t.date.toISOString(), `(期望 ${s.date} ${s.offset})`);
}
// 无 EXIF 的回退
const noExif = await readPhotoTime(new File([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], 'x.jpg', { lastModified: Date.UTC(2026, 0, 1) }));
console.log('无 EXIF →', noExif.source, noExif.date.toISOString());
