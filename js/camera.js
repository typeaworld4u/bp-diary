// 应用内相机：实时取景 + 快门 + 相册入口。
// 需要 HTTPS（或 localhost）下的 getUserMedia；不可用时显示提示，并提供系统相机 / 相册两种替代方式。
import { t } from './i18n.js';

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  album: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
};
const svg = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let root = null, stream = null, handlers = null, busy = false;

export const cameraSupported = () => !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia);

/**
 * 打开相机页
 * @param {{ onCapture(file: File): void, onAlbum(): void, onSystemCamera(): void }} h
 */
export function openCamera(h) {
  handlers = h;
  if (!root) {
    root = document.createElement('div');
    root.className = 'cam';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', onVisibility);
  }
  root.innerHTML = `
    <video class="cam-video" playsinline muted autoplay></video>
    <div class="cam-flash"></div>
    <div class="cam-top">
      <button class="cam-round" data-cam="close" aria-label="${esc(t('close'))}">${svg('close')}</button>
      <div class="cam-title">${esc(t('cam.title'))}</div>
      <span class="cam-round ghost"></span>
    </div>
    <div class="cam-guide" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="cam-hint">${esc(t('cam.hint'))}</div>
    <div class="cam-msg" hidden></div>
    <div class="cam-bottom">
      <button class="cam-album" data-cam="album" aria-label="${esc(t('cam.album'))}">${svg('album')}<span>${esc(t('cam.album'))}</span></button>
      <button class="cam-shutter" data-cam="shot" aria-label="${esc(t('cam.shutter'))}" disabled><span></span></button>
      <span class="cam-album ghost"></span>
    </div>`;
  root.hidden = false;
  document.body.classList.add('cam-open');
  start();
}

export function closeCamera() {
  stop();
  if (root) { root.hidden = true; root.innerHTML = ''; }
  document.body.classList.remove('cam-open');
}

async function start() {
  const video = root.querySelector('.cam-video');
  const shutter = root.querySelector('.cam-shutter');
  if (!cameraSupported()) return showMsg('unavailable');
  try {
    stop();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
    if (!root || root.hidden) return stop(); // 启动过程中已关闭
    video.srcObject = stream;
    await video.play().catch(() => {});
    if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
    shutter.disabled = false;
    root.querySelector('.cam-msg').hidden = true;
  } catch (e) {
    showMsg(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'unavailable');
  }
}

function stop() {
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
  const v = root?.querySelector('.cam-video');
  if (v) v.srcObject = null;
}

function showMsg(kind) {
  const box = root.querySelector('.cam-msg');
  root.querySelector('.cam-shutter').disabled = true;
  root.querySelector('.cam-guide').hidden = true;
  root.querySelector('.cam-hint').hidden = true;
  box.innerHTML = `
    <div class="cam-msg-ic">${svg('alert')}</div>
    <p>${esc(t(kind === 'denied' ? 'cam.denied' : 'cam.unavailable'))}</p>
    <div class="cam-msg-btns">
      <button class="btn primary" data-cam="system">${svg('camera')}${esc(t('cam.system'))}</button>
      <button class="btn" data-cam="album">${svg('album')}${esc(t('cam.albumLong'))}</button>
    </div>`;
  box.hidden = false;
}

async function capture() {
  if (busy || !stream) return;
  const video = root.querySelector('.cam-video');
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return;
  busy = true;
  try {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    const flash = root.querySelector('.cam-flash');
    flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    if (!blob) return;
    const now = Date.now();
    const file = new File([blob], `camera-${now}.jpg`, { type: 'image/jpeg', lastModified: now });
    const h2 = handlers;
    closeCamera();
    h2?.onCapture(file);
  } finally {
    busy = false;
  }
}

function onClick(e) {
  const b = e.target.closest('[data-cam]');
  if (!b) return;
  const h = handlers;
  switch (b.dataset.cam) {
    case 'close': return closeCamera();
    case 'shot': return capture();
    // 相册 / 系统相机：必须在这次点击中同步触发文件选择，iOS 才会弹出
    case 'album': closeCamera(); return h?.onAlbum();
    case 'system': closeCamera(); return h?.onSystemCamera();
  }
}

// 切到后台再回来时，iOS 会停掉相机画面：重新启动
function onVisibility() {
  if (!root || root.hidden) return;
  if (document.hidden) stop();
  else if (root.querySelector('.cam-msg')?.hidden) start(); // 出错提示页不需要重启
}
