/**
 * 读取照片拍摄时间（EXIF DateTimeOriginal）
 * 支持 JPEG 与 HEIC/HEIF（iPhone 原图）：两者的 EXIF 块都以 "Exif\0\0" + TIFF 头开始，
 * 直接在文件字节中定位即可，无需完整解析容器格式。
 */

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TAG_OFFSET_TIME = 0x9010;
const TAG_SUBSEC_ORIGINAL = 0x9291;

/**
 * @param {File} file
 * @returns {Promise<{date: Date, source: 'exif'|'file'|'now'}>}
 */
export async function readPhotoTime(file) {
  try {
    // EXIF 通常在文件开头；HEIC 中可能稍靠后，先读 1MB，找不到再读全文件
    let info = findExif(new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer()));
    if (!info && file.size > 1024 * 1024 && file.size < 40 * 1024 * 1024) {
      info = findExif(new Uint8Array(await file.arrayBuffer()));
    }
    const date = info && toDate(info);
    if (date) return { date, source: 'exif' };
  } catch (e) {
    console.warn('EXIF 解析失败', e);
  }
  // 回退：文件修改时间（若与当前时间几乎相同，则说明不可靠）
  const lm = file.lastModified;
  if (lm && Math.abs(Date.now() - lm) > 60 * 1000) return { date: new Date(lm), source: 'file' };
  return { date: new Date(), source: 'now' };
}

function findExif(bytes) {
  const n = bytes.length - 14;
  for (let i = 0; i < n; i++) {
    // "Exif\0\0"
    if (bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66 && bytes[i + 4] === 0 && bytes[i + 5] === 0) {
      const t = i + 6;
      const le = bytes[t] === 0x49 && bytes[t + 1] === 0x49 && bytes[t + 2] === 0x2a && bytes[t + 3] === 0;
      const be = bytes[t] === 0x4d && bytes[t + 1] === 0x4d && bytes[t + 2] === 0 && bytes[t + 3] === 0x2a;
      if (!le && !be) continue;
      const r = parseTiff(bytes, t, le);
      if (r && (r.original || r.digitized || r.datetime)) return r;
    }
  }
  return null;
}

function parseTiff(bytes, base, le) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o) => dv.getUint16(base + o, le);
  const u32 = (o) => dv.getUint32(base + o, le);
  const inRange = (o, len = 2) => base + o >= 0 && base + o + len <= bytes.length;
  const ascii = (o, count) => {
    let s = '';
    for (let k = 0; k < count; k++) {
      const c = bytes[base + o + k];
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const readIfd = (off) => {
    const out = new Map();
    if (!inRange(off)) return out;
    const count = u16(off);
    for (let k = 0; k < count; k++) {
      const e = off + 2 + k * 12;
      if (!inRange(e, 12)) break;
      const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
      if (type === 2) {
        const valOff = cnt <= 4 ? e + 8 : u32(e + 8);
        if (inRange(valOff, cnt)) out.set(tag, ascii(valOff, cnt));
      } else if (type === 4 || type === 13) {
        out.set(tag, u32(e + 8));
      }
    }
    return out;
  };
  if (!inRange(4, 4)) return null;
  const ifd0 = readIfd(u32(4));
  const res = { datetime: ifd0.get(TAG_DATETIME) };
  const exifOff = ifd0.get(TAG_EXIF_IFD);
  if (typeof exifOff === 'number') {
    const ex = readIfd(exifOff);
    res.original = ex.get(TAG_DATETIME_ORIGINAL);
    res.digitized = ex.get(TAG_DATETIME_DIGITIZED);
    res.offset = ex.get(TAG_OFFSET_TIME_ORIGINAL) || ex.get(TAG_OFFSET_TIME);
    res.subsec = ex.get(TAG_SUBSEC_ORIGINAL);
  }
  return res;
}

function toDate(info) {
  const s = info.original || info.digitized || info.datetime;
  const m = s && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (!m) return null;
  const [, Y, Mo, D, h, mi, se] = m.map(Number);
  if (Y < 1990) return null;
  const off = info.offset && /^([+-])(\d{2}):(\d{2})$/.exec(info.offset);
  if (off) {
    // 带时区：精确换算为绝对时间
    const sign = off[1] === '-' ? -1 : 1;
    const offMin = sign * (Number(off[2]) * 60 + Number(off[3]));
    return new Date(Date.UTC(Y, Mo - 1, D, h, mi, se) - offMin * 60000);
  }
  // 无时区：按设备本地时间理解
  return new Date(Y, Mo - 1, D, h, mi, se);
}
