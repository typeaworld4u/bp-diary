/** 照片加载、缩放、缩略图与指纹 */

/** 加载图片文件（浏览器会自动按 EXIF 方向旋转） */
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Object.assign(new Error('image'), { code: /heic|heif/i.test(file.type || file.name) ? 'err.heic' : 'err.image' }));
    };
    img.src = url;
  });
}

/**
 * 把图片顺时针旋转 deg（90/180/270）度，返回新的图片对象
 * （浏览器已按 EXIF 方向摆正；这里处理的是“拍的时候手机横/竖着”导致屏幕内容本身是侧的）
 */
export function rotateImage(img, deg) {
  const q = (((deg / 90) % 4) + 4) % 4;
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = q % 2 ? H : W;
  c.height = q % 2 ? W : H;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((q * Math.PI) / 2);
  ctx.drawImage(img, -W / 2, -H / 2);
  return new Promise((resolve, reject) => {
    c.toBlob((blob) => {
      if (!blob) return reject(Object.assign(new Error('rotate'), { code: 'err.rotate' }));
      c.width = c.height = 0; // 尽快释放画布内存（iOS 对画布总内存有限制）
      const url = URL.createObjectURL(blob);
      const out = new Image();
      out.onload = () => resolve({ img: out, url });
      out.onerror = () => reject(Object.assign(new Error('rotate'), { code: 'err.rotate' }));
      out.src = url;
    }, 'image/jpeg', 0.92);
  });
}

/**
 * 把大照片缩小到长边不超过 maxSide，返回新的图片对象（小于该尺寸时原样返回）。
 * iPhone 照片可达 2400–4800 万像素，直接在画布上旋转/编码会非常慢，还可能超出 Safari 的画布上限。
 */
export function shrinkImage(img, url, maxSide = 2048) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const s = maxSide / Math.max(W, H);
  if (s >= 1) return Promise.resolve({ img, url });
  const c = document.createElement('canvas');
  c.width = Math.round(W * s); c.height = Math.round(H * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((resolve) => {
    c.toBlob((blob) => {
      if (!blob) return resolve({ img, url }); // 失败时退回原图
      const nurl = URL.createObjectURL(blob);
      const out = new Image();
      out.onload = () => { URL.revokeObjectURL(url); c.width = c.height = 0; resolve({ img: out, url: nurl }); };
      out.onerror = () => { URL.revokeObjectURL(nurl); resolve({ img, url }); };
      out.src = nurl;
    }, 'image/jpeg', 0.92);
  });
}

/** 把图片绘制到不超过 maxSide 的画布并取像素 */
export function imageToData(img, maxSide = 1400) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const s = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.round(W * s), h = Math.round(H * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** 生成缩略图 dataURL（可指定相对区域裁剪） */
export function makeThumb(img, maxSide = 360, rect = null, quality = 0.72) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sx = r.x * W, sy = r.y * H, sw = r.w * W, sh = r.h * H;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * s)); c.height = Math.max(1, Math.round(sh * s));
  c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

/** 照片指纹：大小 + 首尾若干字节的 FNV-1a 哈希（无需安全上下文） */
export async function photoKey(file) {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 65536)).arrayBuffer());
  let h = 0x811c9dc5;
  for (const arr of [head, tail]) for (let i = 0; i < arr.length; i++) { h ^= arr[i]; h = Math.imul(h, 0x01000193) >>> 0; }
  return `${file.size.toString(36)}-${h.toString(36)}`;
}
