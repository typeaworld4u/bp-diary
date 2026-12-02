// 后台线程中运行识别，避免识别期间页面卡死
import { recognize } from './recognizer.js';

self.onmessage = (e) => {
  const { id, img, opts } = e.data;
  try {
    self.postMessage({ id, res: recognize(img, opts) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
