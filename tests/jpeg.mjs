// 用 macOS 自带的 sips 解码 JPEG 为 RGBA（测试用）
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 用 sips 把 JPEG 转为 BMP 并解析为 RGBA */
export function loadJpeg(path) {
  const bmp = join(tmpdir(), `bp-real-${process.pid}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', path, '--out', bmp], { stdio: 'ignore' });
  const b = readFileSync(bmp);
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const h = Math.abs(hRaw), bottomUp = hRaw > 0, Bpp = bpp / 8;
  const stride = Math.ceil((w * bpp) / 32) * 4;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = off + (bottomUp ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) {
      const p = row + x * Bpp, q = (y * w + x) * 4;
      data[q] = b[p + 2]; data[q + 1] = b[p + 1]; data[q + 2] = b[p]; data[q + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

