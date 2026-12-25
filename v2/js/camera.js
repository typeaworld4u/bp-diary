/** 网页相机：打开后置镜头、取一帧、照明。界面在 capture.js */
const isDenied = (e) => ['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(e?.name);
/** 先要高分辨率，失败再逐级放宽：部分安卓机对 4K 会报错，或打开后一直黑屏 */
const ATTEMPTS = [
  { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
  { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: { ideal: 'environment' } },
  true,
];
let stream = null, video = null, seq = 0;

export function stopCamera() {
  seq++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) video.srcObject = null;
}

/** 返回 'ready' / 'denied' / 'unavailable'；启动途中被关掉时返回 null */
export async function startCamera(el) {
  stopCamera();
  video = el;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return 'unavailable';
  const my = seq, tries = ATTEMPTS.map((v) => async () => [v]);
  // 都不行再逐个镜头试：有的安卓机默认选中的后置镜头是打不开的深度镜头
  tries.push(async () => {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId), back = all.filter((d) => /back|rear|environment|后/i.test(d.label));
    return [...back, ...all.filter((d) => !back.includes(d))].map((d) => ({ deviceId: { exact: d.deviceId } }));
  });
  for (const next of tries) {
    for (const v of await next().catch(() => [])) {
      let s = null;
      const drop = () => s?.getTracks().forEach((t) => t.stop());
      try {
        s = await navigator.mediaDevices.getUserMedia({ audio: false, video: v });
        if (my !== seq) { drop(); return null; }
        el.srcObject = s;
        el.play().catch(() => {});
        await frames(el, 5000);
        if (my !== seq) { drop(); return null; }
        stream = s;
        return 'ready';
      } catch (e) {
        drop();
        if (my !== seq) return null;
        el.srcObject = null;
        console.warn('[camera]', e?.name, e?.message);
        if (isDenied(e)) return 'denied'; // 权限问题，换参数也没用
      }
    }
  }
  return 'unavailable';
}
/** 等到真正有画面，超时视为失败 */
function frames(v, ms) {
  return new Promise((resolve, reject) => {
    const evs = ['loadedmetadata', 'loadeddata', 'playing', 'resize'];
    const done = () => {
      clearTimeout(timer);
      evs.forEach((e) => v.removeEventListener(e, check));
      if (v.videoWidth) resolve(); else reject(Object.assign(new Error('no video frames'), { name: 'NoFramesError' }));
    };
    const check = () => { if (v.videoWidth) done(); }, timer = setTimeout(done, ms);
    evs.forEach((e) => v.addEventListener(e, check));
    check();
  });
}

const track = () => stream?.getVideoTracks()[0];
export const hasTorch = () => !!track()?.getCapabilities?.().torch;
export const setTorch = (on) => track()?.applyConstraints({ advanced: [{ torch: on }] });

/** 取当前画面；没有成功时返回 null */
export async function grab() {
  const w = video?.videoWidth, h = video?.videoHeight;
  if (!stream || !w || !h) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(video, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)), now = Date.now();
  c.width = c.height = 0;
  return blob && new File([blob], `camera-${now}.jpg`, { type: 'image/jpeg', lastModified: now });
}
