/** 拍照 → 识别 → 确认 →（框选）。整个流程在同一个全屏页里切换 */
import { t } from '../../js/i18n.js';
import { loadImage, shrinkImage, rotateImage, imageToData, makeThumb, photoKey } from '../../js/image.js';
import { readPhotoTime } from '../../js/exif.js';
import { L, $, esc, icon, on, prefs, note, Fmt, num, isIOS, VERSION } from './core.js';
import { openLayer, closeLayer, frame, ask, say, spinner } from './layers.js';
import { db, state, commit, diffFields } from './data.js';
import { openEntry, metaForm, readReading, digits, showError, once, rerender } from './forms.js';
import { startCamera, stopCamera, hasTorch, setTorch, grab } from './camera.js';
import { read, summary, roundRect, uprightRect } from './recognize.js';
import { timeNote } from './pages.js';

const KEYS = ['sys', 'dia', 'pulse'];
let flow = null; // { layer, sheet, queue, total, fromCamera, shot, mode }

// 相机和框选页固定深色，浏览器顶栏跟着变
const metas = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content]);
const dark = (yes) => { metas.forEach(([m, c]) => (m.content = yes ? '#1d3237' : c)); document.documentElement.classList.toggle('cam-open', yes); };

// --- 相机 ---
export function openCapture() {
  if (flow) return;
  flow = { queue: [], total: 0, shot: null, mode: 'camera' };
  flow.layer = openLayer({
    kind: 'full', html: '', label: L('拍照识别', 'Scan monitor'),
    guard: () => { if (!flow?.queue.length) return false; leave(); return true; },
    onClose: () => { stopCamera(); dark(false); release(flow.shot); flow = null; },
  });
  flow.sheet = flow.layer.sheet;
  camera();
}
/** 还有没处理的照片时先问一声 */
async function leave() {
  if (await ask({ title: L('放弃剩余的照片？', 'Discard the remaining photos?'), ok: L('放弃', 'Discard'), cancel: L('继续', 'Keep going'), danger: true })) closeLayer();
}
const release = (s) => s && URL.revokeObjectURL(s.url);
function show(mode, html) { flow.mode = mode; flow.sheet.className = `sheet ${mode}`; flow.sheet.innerHTML = html; dark(mode === 'camera'); }

const side = (act, ic, label) => `<button class="cam-side" data-act="${act}">${icon(ic)}<span>${label}</span></button>`;
async function camera() {
  show('camera', `<div class="cam-view"><video playsinline muted autoplay></video><div class="cam-frame" hidden><i></i><i></i><i></i><i></i><p>${L('让血压计屏幕填满方框', 'Fill the frame with the monitor’s screen')}</p></div><div class="cam-off" hidden></div><div class="cam-flash"></div>
      <div class="cam-top"><button class="round" data-act="layer-close" aria-label="${L('关闭', 'Close')}">${icon('close')}</button><button class="round" data-act="torch" aria-pressed="false" aria-label="${L('照明', 'Light')}" hidden>${icon('light')}</button></div></div>
    <div class="cam-bar">${side('album', 'photo', L('相册', 'Photos'))}<button class="shutter" data-act="shutter" aria-label="${L('拍照', 'Take photo')}" disabled></button>${side('manual', 'pencil', L('手动', 'Manual'))}</div>`);
  const { sheet } = flow, res = await startCamera($('video', sheet));
  if (!res || flow?.sheet !== sheet || flow.mode !== 'camera') return;
  const ready = res === 'ready';
  $('.shutter', sheet).disabled = !ready;
  $('.cam-frame', sheet).hidden = !ready;
  $('[data-act="torch"]', sheet).hidden = !ready || !hasTorch();
  if (ready) return;
  const why = res !== 'denied' ? 'cam.unavailable' : /Android/i.test(navigator.userAgent) ? 'cam.deniedAndroid' : isIOS ? 'cam.denied' : 'cam.deniedOther';
  $('.cam-off', sheet).innerHTML = `${icon('camera')}<p role="alert">${esc(t(why))}</p><button class="btn" data-act="system-camera">${esc(t('cam.system'))}</button>`;
  $('.cam-off', sheet).hidden = false;
}
// 切到后台再回来，手机会停掉画面：重新打开
document.addEventListener('visibilitychange', () => {
  if (flow?.mode !== 'camera' || !$('.cam-off', flow.sheet).hidden) return;
  if (document.hidden) stopCamera(); else camera();
});

on({
  // 选照片必须在这次点击里同步触发，iOS 才会弹出
  album: () => $('#pickPhotos').click(),
  'system-camera': () => $('#pickCamera').click(),
  // 等相机页完全退出再弹录入页，否则 Safari 的状态栏会一直留着相机页的深色
  manual: async () => { await closeLayer(); setTimeout(openEntry, 320); },
  torch: async (el) => { const v = el.getAttribute('aria-pressed') !== 'true'; try { await setTorch(v); el.setAttribute('aria-pressed', v); } catch (e) { console.warn(e); } },
  shutter: (el) => once(el, async () => {
    const fl = $('.cam-flash', flow.sheet);
    fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
    const file = await grab();
    if (!flow) return;
    if (file) addFiles([file], true); else say(L('这张没有拍成，请再试一次', 'That photo didn’t work. Please try again.'));
  }),
});

// --- 识别 ---
export function addFiles(files, fromCamera) {
  const list = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if (!list.length || !flow) return;
  stopCamera();
  Object.assign(flow, { queue: list, total: list.length, fromCamera });
  next();
}
async function next() {
  const f = flow, file = f.queue.shift();
  release(f.shot); f.shot = null;
  if (!file) return closeLayer();
  const i = f.total - f.queue.length;
  show('busy', `${spinner}<p role="status">${f.total > 1 ? L(`正在识别 ${i}/${f.total}`, `Reading ${i}/${f.total}`) : L('正在识别读数…', 'Reading the display…')}</p>`);
  try {
    const shot = await load(file, f.fromCamera);
    if (flow !== f) return release(shot);
    f.shot = shot;
    review();
  } catch (e) {
    console.warn(e);
    if (flow === f) show('failed', `${icon('photo')}<p role="alert">${esc(t(e.code || 'err.image'))}</p><button class="btn" data-act="shot-next">${f.queue.length ? L('跳过，下一张', 'Skip to next') : L('关闭', 'Close')}</button>`);
  }
}
const debug = () => prefs.get('debug', false);
async function load(file, fromCamera) {
  let [{ img, url }, taken, key] = await Promise.all([loadImage(file), readPhotoTime(file), photoKey(file)]);
  ({ img, url } = await shrinkImage(img, url, 2048));
  const s = { img, url, key, note: '', touched: new Set(), values: {} };
  s.res = await read(imageToData(img), { debug: debug() });
  s.first = summary(s.res); // 首次自动识别的结果，之后框选重识别不会覆盖
  await upright(s);
  // 照片时间在未来说明相机时钟不对，不采用
  const now = Date.now(), at = taken.date.getTime(), future = at > now + 60e3;
  if (fromCamera && (taken.source !== 'exif' || future)) { s.source = 'camera'; s.time = Math.min(file.lastModified || now, now); }
  else { s.source = future ? 'now' : taken.source; s.time = future ? now : at; }
  fill(s);
  return s;
}
/** 识别时发现屏幕是侧着的：把照片摆正 */
async function upright(s) {
  const d = s.res.debug, deg = d?.rotation || 0;
  if (!deg) return;
  await turn(s, deg);
  s.res.debug = { ...d, rect: uprightRect(d.rect, deg), rotation: 0 };
}
async function turn(s, deg) { const r = await rotateImage(s.img, deg); URL.revokeObjectURL(s.url); Object.assign(s, r); }
function fill(s) { for (const k of KEYS) s.values[k] = String(s.res[k] ?? ''); s.touched.clear(); }
/** 需要用户核对的项；整体没认准时，单项把握再高也不可信 */
const low = (s, k) => !s.touched.has(k) && (!s.res.ok || !s.values[k] || s.res.confidence[k] < 0.6);

// --- 确认 ---
function review() {
  const f = flow, s = f.shot, more = f.queue.length > 0, i = f.total - f.queue.length, dup = state.records.find((r) => r.photoKey === s.key);
  const tool = (act, ic, label) => `<button data-act="${act}">${icon(ic)}${label}</button>`;
  show('review', frame({
    title: f.total > 1 ? L(`确认读数 ${i}/${f.total}`, `Review ${i}/${f.total}`) : L('确认读数', 'Review'), right: more ? [L('跳过', 'Skip'), 'shot-next'] : null,
    body: `<div class="shot"><button class="photo" data-act="photo-zoom"><canvas></canvas>${spinner}</button><div class="fields"></div></div><div class="tools">${tool('shot-turn', 'rotate', L('旋转', 'Rotate'))}${tool('shot-crop', 'crop', L('框选屏幕', 'Select screen'))}</div>
      <div class="warns"></div>${dup ? note('warn', L(`这张照片已在 ${Fmt.mdt(dup.time)} 保存过（${num(dup.sys)}/${num(dup.dia)}），再保存会多一条记录。`, `This photo was already saved for ${Fmt.mdt(dup.time)} (${num(dup.sys)}/${num(dup.dia)}). Saving adds another record.`)) : ''}<div class="err"></div>
      ${metaForm(s.time, s.note, timeNote(s.source))}<div class="debug"></div>`,
    foot: `<button class="btn" data-act="shot-save">${more ? L('保存，下一张', 'Save & next') : L('保存', 'Save')}</button>`,
  }));
  drawShot();
}
/** 照片、三个数字和提示：旋转或框选之后只重画这些，时间和备注不动 */
function drawShot() {
  const { sheet, shot: s } = flow;
  drawPhoto();
  const names = { sys: [L('收缩压', 'Systolic'), 'mmHg'], dia: [L('舒张压', 'Diastolic'), 'mmHg'], pulse: [L('脉搏', 'Pulse'), L('次/分', 'bpm')] };
  $('.fields', sheet).innerHTML = KEYS.map((k) => { const lo = low(s, k), [l, u] = names[k]; return `<label class="field ${k} ${lo ? 'low' : ''}"><span><span>${l}</span><span data-u="${u}">${lo ? L('请核对', 'Check') : u}</span></span><input data-f="${k}" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="–" value="${esc(s.values[k])}"></label>`; }).join('');
  sheet.querySelectorAll('.fields input').forEach((el) => el.addEventListener('input', () => {
    const k = el.dataset.f, box = el.closest('.field'), u = $('[data-u]', box);
    s.values[k] = digits(el); s.touched.add(k);
    box.classList.remove('low'); u.textContent = u.dataset.u;
  }));
  $('.warns', sheet).innerHTML = s.res.ok ? '' : note('warn', L('没能认准。可以直接填写，或点「框选屏幕」只框住液晶屏再试。', 'Couldn’t read this reliably. Enter the numbers, or tap Select screen and frame just the LCD.'));
  if (debug()) drawDebug($('.debug', sheet), s.res);
}
/** 默认放大到识别出的屏幕，方便和右边的数字对照；点一下看整张 */
function drawPhoto() {
  const { sheet, shot: s } = flow, W = s.img.naturalWidth, H = s.img.naturalHeight, r = s.res.debug?.rect, zoom = !s.whole && s.res.ok && r;
  let [x, y, w, h] = [0, 0, W, H];
  if (zoom) { x = r.x * W; w = r.w * W; h = Math.min(H, Math.max(r.h * H, w * 1.7)); y = Math.min(H - h, Math.max(0, (r.y + r.h / 2) * H - h / 2)); }
  const c = $('.photo canvas', sheet), k = Math.min(1, 900 / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(s.img, x, y, w, h, 0, 0, c.width, c.height);
  $('.photo', sheet).setAttribute('aria-label', zoom ? L('照片里的液晶屏，点一下看整张', 'Monitor screen. Tap for the whole photo') : L('整张照片', 'Whole photo'));
}
function drawDebug(box, res) {
  const d = res.debug, c = res.confidence;
  box.innerHTML = `<section class="card">${d?.mask ? '<canvas></canvas>' : ''}<p class="sub">${esc(d ? L(`得分 ${res.score}，置信度 ${c.sys}/${c.dia}/${c.pulse}，字高 ${d.D}，倾斜 ${d.shear.toFixed(3)}，用时 ${res.elapsed} 毫秒`, `Score ${res.score}, confidence ${c.sys}/${c.dia}/${c.pulse}, digit ${d.D}px, slant ${d.shear.toFixed(3)}, ${res.elapsed} ms`) : L(`没有找到像数字的区域，用时 ${res.elapsed} 毫秒`, `No digits found, ${res.elapsed} ms`))}</p></section>`;
  if (!d?.mask) return;
  const cv = $('canvas', box), g = cv.getContext('2d'), im = new ImageData(d.maskW, d.maskH), px = new Uint32Array(im.data.buffer);
  cv.width = d.maskW; cv.height = d.maskH;
  for (let i = 0; i < px.length; i++) px[i] = d.mask[i] ? 0xff1e1e1e : 0xfffafafa;
  g.putImageData(im, 0, 0);
  g.lineWidth = 2; g.font = 'bold 14px sans-serif';
  for (const b of d.boxes) {
    g.strokeStyle = g.fillStyle = b.role === 'pulse' ? '#4b7079' : b.role ? '#0b8a74' : '#e07b00';
    g.strokeRect(b.x0 - 1, b.y0 - 1, b.x1 - b.x0 + 3, b.y1 - b.y0 + 3);
    g.fillText(b.digit, b.x0, Math.max(12, b.y0 - 4));
  }
}
/** 处理期间按钮不能点；处理完时如果用户已经离开，就不再动界面 */
async function working(fn) {
  const f = flow, s = f.shot, btns = f.sheet.querySelectorAll('.tools button, .sheet-foot .btn, .photo, [data-act="shot-next"]');
  btns.forEach((b) => (b.disabled = true)); f.sheet.classList.add('working');
  let error = '';
  try { error = (await fn(s)) || ''; } catch (e) { console.warn(e); error = t(e.code || 'err.image'); }
  if (flow !== f || f.shot !== s) return;
  btns.forEach((b) => (b.disabled = false)); f.sheet.classList.remove('working');
  drawShot(); showError(f.sheet, error);
}
on({
  'photo-zoom': () => { flow.shot.whole = !flow.shot.whole; drawPhoto(); },
  'shot-next': next,
  'shot-turn': () => working(async (s) => {
    await turn(s, 90);
    s.res = await read(imageToData(s.img), { rotations: [0], debug: debug() });
    if (s.res.ok) fill(s);
  }),
  'shot-crop': () => openCrop(flow.shot),
  'shot-save': (el) => once(el, async () => {
    const f = flow, s = f.shot, r = readReading(f.sheet, s.time);
    if (r.error) return showError(f.sheet, r.error);
    const fields = diffFields(s.first, r.value), recognized = { ...s.first, appVersion: VERSION };
    if (s.rerun) recognized.cropRerun = s.rerun;
    // 改过识别结果的，多留一张较清晰的照片，供导出标注
    const rec = {
      ...r.value, source: 'photo', timeSource: r.timeChanged ? 'manual' : s.source, thumb: makeThumb(s.img, 480), photoKey: s.key, recognized,
      ...(fields.length ? { correction: { fields, at: Date.now() }, sample: makeThumb(s.img, 1280, null, 0.85) } : {}),
    };
    if (!(await commit(() => db.put(rec)))) return;
    rerender(); say(L('已保存', 'Saved'));
    if (flow === f) await next();
  }),
});

// --- 框选 ---
let crop = null;
function openCrop(s) {
  const start = s.res.debug?.rect, r = start && start.w * start.h < 0.6 ? { ...start } : { x: 0.15, y: 0.2, w: 0.7, h: 0.4 };
  const { sheet } = openLayer({
    kind: 'full', label: L('框选屏幕', 'Select screen'), onClose: () => { window.removeEventListener('resize', fit); dark(false); },
    html: `<header><h1>${L('框选屏幕', 'Select screen')}</h1><p>${L('拖动四角，只框住液晶屏', 'Drag the corners around just the LCD')}</p></header><div class="crop-area"><div class="crop-photo"><img src="${s.url}" alt="" draggable="false"><div class="crop-shade"><div></div></div><div class="crop-box"><i data-h="tl"></i><i data-h="tr"></i><i data-h="bl"></i><i data-h="br"></i></div></div></div>
      <footer><button class="btn cam" data-act="layer-close">${L('取消', 'Cancel')}</button><button class="btn white" data-act="crop-run">${L('识别此区域', 'Scan this area')}</button></footer>`,
  });
  sheet.classList.add('crop');
  dark(true);
  crop = r;
  const area = $('.crop-area', sheet), photo = $('.crop-photo', sheet), box = $('.crop-box', sheet), W = s.img.naturalWidth, H = s.img.naturalHeight;
  function fit() { const k = Math.min(area.clientWidth / W, area.clientHeight / H); photo.style.width = `${W * k}px`; photo.style.height = `${H * k}px`; }
  const shade = $('.crop-shade div', sheet), place = () => { shade.style.cssText = box.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`; };
  fit(); place();
  window.addEventListener('resize', fit);
  const cl = (v, a, b) => Math.min(b, Math.max(a, v)), MIN = 0.06;
  let g = null;
  box.addEventListener('pointerdown', (e) => { if (g) return; g = { id: e.pointerId, h: e.target.dataset.h || '', x: e.clientX, y: e.clientY, s: { ...r } }; box.setPointerCapture(e.pointerId); e.preventDefault(); });
  box.addEventListener('pointermove', (e) => {
    if (e.pointerId !== g?.id) return;
    const { h, s: o } = g, dx = (e.clientX - g.x) / photo.clientWidth, dy = (e.clientY - g.y) / photo.clientHeight;
    if (!h) { r.x = cl(o.x + dx, 0, 1 - o.w); r.y = cl(o.y + dy, 0, 1 - o.h); return place(); }
    if (h.includes('l')) { r.x = cl(o.x + dx, 0, o.x + o.w - MIN); r.w = o.x + o.w - r.x; } else r.w = cl(o.w + dx, MIN, 1 - o.x);
    if (h.includes('t')) { r.y = cl(o.y + dy, 0, o.y + o.h - MIN); r.h = o.y + o.h - r.y; } else r.h = cl(o.h + dy, MIN, 1 - o.y);
    place();
  });
  for (const ev of ['pointerup', 'pointercancel']) box.addEventListener(ev, (e) => { if (e.pointerId === g?.id) g = null; });
}
on({
  'crop-run': async () => {
    const rect = { ...crop };
    await closeLayer();
    if (flow?.shot) await working(async (s) => {
      s.res = await read(imageToData(s.img), { rect, debug: debug() });
      s.rerun = { ...summary(s.res), rect: roundRect(rect) };
      await upright(s);
      fill(s); s.whole = false;
      return s.res.ok ? '' : L('还是没能认准，请手动填写。', 'Still couldn’t read it. Please enter it manually.');
    });
  },
});
