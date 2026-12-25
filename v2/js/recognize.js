/** 识别放到后台线程；浏览器不支持时退回主线程 */
import { recognize } from '../../js/recognizer.js';

let worker = null, seq = 0;
const jobs = new Map();
function start() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('../../js/recognize-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, res, error } }) => {
      const job = jobs.get(id);
      jobs.delete(id);
      if (error) job?.reject(new Error(error)); else job?.resolve(res);
    };
    worker.onerror = (e) => { // 后台线程加载失败：等待中的任务改在主线程重跑
      console.warn('recognize worker unavailable', e.message);
      worker = false;
      for (const job of jobs.values()) job.local();
      jobs.clear();
    };
  } catch { worker = false; }
  return worker;
}
export function read(img, opts) {
  const w = start(), local = () => new Promise((r) => setTimeout(r, 30)).then(() => recognize(img, opts));
  if (!w) return local();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    jobs.set(id, { resolve, reject, local: () => local().then(resolve, reject) });
    w.postMessage({ id, img: { width: img.width, height: img.height, data: img.data }, opts });
  });
}

/** 照片摆正后，识别区域跟着转过去（数值不变） */
export function uprightRect({ x, y, w, h }, deg) {
  return deg === 90 ? { x: 1 - y - h, y: x, w: h, h: w } : deg === 180 ? { x: 1 - x - w, y: 1 - y - h, w, h } : deg === 270 ? { x: y, y: 1 - x - w, w: h, h: w } : { x, y, w, h };
}
export const roundRect = (r) => (r ? Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Math.round(r[k] * 1000) / 1000])) : null);
/** 识别结果中值得留存的部分，与旧版同样的字段 */
export const summary = (res) => ({
  sys: res.sys ?? null, dia: res.dia ?? null, pulse: res.pulse ?? null,
  confidence: res.confidence, score: res.score, ok: !!res.ok, rotation: res.debug?.rotation || 0, screen: roundRect(res.debug?.rect),
});
