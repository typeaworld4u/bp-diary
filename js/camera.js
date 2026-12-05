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

// 依次尝试的取景约束：先要高分辨率，失败再逐级放宽。
// 部分安卓机对 4K 约束会报 NotReadableError / OverconstrainedError，或打开后一直黑屏。
const ATTEMPTS = [
  { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
  { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: { ideal: 'environment' } },
  true,
];
const FRAME_TIMEOUT = 5000; // 拿到流后多久没有画面就视为失败、换下一种方式
const isDenied = (e) => e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError' || e?.name === 'SecurityError';
let seq = 0; // 每次 start/stop 递增；过期的启动流程会自行释放拿到的流

async function start() {
  const video = root.querySelector('.cam-video');
  const shutter = root.querySelector('.cam-shutter');
  if (!cameraSupported()) return showMsg('unavailable', window.isSecureContext ? 'NoMediaDevices' : 'InsecureContext');
  stop();
  const my = ++seq;
  const alive = () => my === seq && root && !root.hidden;
  let lastErr = null;

  // 先按约束尝试；都不行再逐个尝试具体摄像头（有的安卓机默认选中的后置镜头是打不开的深度/黑白镜头）
  const tries = ATTEMPTS.map((v) => () => v);
  tries.push(async () => {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
    const back = devs.filter((d) => /back|rear|environment|后/i.test(d.label));
    return [...back, ...devs.filter((d) => !back.includes(d))].map((d) => ({ deviceId: { exact: d.deviceId } }));
  });

  for (const next of tries) {
    let list;
    try { list = await next(); } catch (e) { lastErr = e; continue; }
    for (const constraints of [].concat(list)) {
      let s = null;
      try {
        s = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
        if (!alive()) return s.getTracks().forEach((tr) => tr.stop()); // 启动过程中已关闭或重启
        video.srcObject = s;
        video.play().catch(() => {});
        await waitForFrames(video, FRAME_TIMEOUT);
        if (!alive()) return s.getTracks().forEach((tr) => tr.stop());
        stream = s;
        shutter.disabled = false;
        root.querySelector('.cam-msg').hidden = true;
        return;
      } catch (e) {
        s?.getTracks().forEach((tr) => tr.stop());
        if (video.srcObject === s) video.srcObject = null;
        if (!alive()) return;
        lastErr = e;
        console.warn('[camera]', e?.name, e?.message, constraints);
        if (isDenied(e)) return showMsg('denied', e.name); // 权限问题，换约束也没用
      }
    }
  }
  showMsg('unavailable', lastErr?.name || 'Error');
}

/** 等到 video 真正有画面（videoWidth > 0），超时则抛错 */
function waitForFrames(video, ms) {
  return new Promise((resolve, reject) => {
    const evs = ['loadedmetadata', 'loadeddata', 'playing', 'resize'];
    const done = (ok) => {
      clearTimeout(timer);
      evs.forEach((ev) => video.removeEventListener(ev, check));
      ok ? resolve() : reject(Object.assign(new Error('no video frames'), { name: 'NoFramesError' }));
    };
    const check = () => { if (video.videoWidth > 0) done(true); };
    const timer = setTimeout(() => done(video.videoWidth > 0), ms);
    evs.forEach((ev) => video.addEventListener(ev, check));
    check();
  });
}

function stop() {
  seq++;
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
  const v = root?.querySelector('.cam-video');
  if (v) v.srcObject = null;
}

const isAndroid = () => /Android/i.test(navigator.userAgent);
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function showMsg(kind, code) {
  const box = root.querySelector('.cam-msg');
  root.querySelector('.cam-shutter').disabled = true;
  root.querySelector('.cam-guide').hidden = true;
  root.querySelector('.cam-hint').hidden = true;
  const key = kind !== 'denied' ? 'cam.unavailable'
    : isAndroid() ? 'cam.deniedAndroid' : isIOS() ? 'cam.denied' : 'cam.deniedOther';
  box.innerHTML = `
    <div class="cam-msg-ic">${svg('alert')}</div>
    <p>${esc(t(key))}</p>
    ${code ? `<p class="cam-msg-code">${esc(code)}</p>` : ''}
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
