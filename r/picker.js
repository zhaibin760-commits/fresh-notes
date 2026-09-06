// 全屏取色层：把主进程抓好的屏幕截图原样铺回虚拟桌面，鼠标当吸管用。
// 之所以自己画这一层：Electron 自带的 EyeDropper 放大镜出不了自家窗口边界，
// 窗口外的壁纸、别的程序的颜色它都取不到。
const stage = document.getElementById('stage');
const card = document.getElementById('card');
const mag = document.getElementById('mag');
const chip = document.getElementById('chip');
const hexEl = document.getElementById('hex');
const magCtx = mag.getContext('2d', { willReadFrequently: true });

const ZOOM = 10; // 放大镜倍率：一个屏幕像素画成 10 CSS px
const SIDE = 15; // 放大镜取 15 像素见方（奇数，正中间那格就是光标下那个像素）

let desktop = null; // 虚拟桌面（DIP）：取色窗左上角就是它的原点
let shots = [];     // 每块屏一份：{cv, ctx, iw, ih, bounds}
let hover = null;   // 光标下那个像素：{s, px, py, hex}
let settled = false;
let vw = innerWidth, vh = innerHeight, cardW = 0, cardH = 0;

// 这个页面不加载 r/main.js，异常转发要自己接：否则取色窗卡死时 crash.log 里什么都没有
window.addEventListener('error', (e) => window.api?.reportError?.(
  `picker: ${e.message} at ${(e.filename || '').split(/[\\/]/).pop()}:${e.lineno}:${e.colno}`));

const toHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

function pixelAt(cx, cy) {
  if (!desktop) return null;
  for (const s of shots) {
    const lx = cx + desktop.x - s.bounds.x;
    const ly = cy + desktop.y - s.bounds.y;
    // 多屏拼出来的虚拟桌面中间可能有取不到的空隙，落在那儿就当没有像素
    if (lx < 0 || ly < 0 || lx >= s.bounds.width || ly >= s.bounds.height) continue;
    // 换算用截图自身的尺寸：DPI 和抓屏缩放一并吸收掉，不必知道 scaleFactor
    const px = Math.min(s.iw - 1, Math.floor((lx * s.iw) / s.bounds.width));
    const py = Math.min(s.ih - 1, Math.floor((ly * s.ih) / s.bounds.height));
    const d = s.ctx.getImageData(px, py, 1, 1).data;
    return { s, px, py, hex: toHex(d[0], d[1], d[2]) };
  }
  return null;
}

function drawMag(p) {
  const r = (SIDE - 1) / 2;
  magCtx.imageSmoothingEnabled = false;
  magCtx.clearRect(0, 0, mag.width, mag.height);
  magCtx.drawImage(p.s.cv, p.px - r, p.py - r, SIDE, SIDE, 0, 0, SIDE * ZOOM, SIDE * ZOOM);
  // 正中间那格描一圈，不然用户不知道该认哪个像素；深浅底都看得见的两圈
  magCtx.lineWidth = 1;
  magCtx.strokeStyle = 'rgba(255,255,255,.9)';
  magCtx.strokeRect(r * ZOOM + 0.5, r * ZOOM + 0.5, ZOOM - 1, ZOOM - 1);
  magCtx.strokeStyle = 'rgba(0,0,0,.55)';
  magCtx.strokeRect(r * ZOOM - 0.5, r * ZOOM - 0.5, ZOOM + 1, ZOOM + 1);
}

function placeCard(cx, cy) {
  let x = cx + 22, y = cy + 22;
  if (x + cardW > vw - 8) x = cx - cardW - 22; // 靠边时翻到另一侧，别把卡片顶出屏幕
  if (y + cardH > vh - 8) y = cy - cardH - 22;
  card.style.transform = `translate(${Math.max(4, x)}px,${Math.max(4, y)}px)`;
}

document.addEventListener('mousemove', (e) => {
  const p = pixelAt(e.clientX, e.clientY);
  hover = p;
  if (!p) { card.style.display = 'none'; return; }
  card.style.display = 'block';
  // 卡片尺寸只在第一次显示时量：内容宽度恒定（放大镜 + 七位十六进制），
  // 每次移动都读 offsetWidth 就是拿一次强制回流换一行读数
  if (!cardW) { cardW = card.offsetWidth; cardH = card.offsetHeight; }
  drawMag(p);
  hexEl.textContent = p.hex;
  chip.style.background = p.hex;
  placeCard(e.clientX, e.clientY);
});

function finish(hex) {
  if (settled) return;
  settled = true;
  window.api.pickerDone(hex || null);
}
document.addEventListener('click', () => { if (hover) finish(hover.hex); });
document.addEventListener('contextmenu', (e) => { e.preventDefault(); finish(null); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(null); });
window.addEventListener('resize', () => { vw = innerWidth; vh = innerHeight; });

async function init() {
  const payload = await window.api.pickerLoad();
  if (!payload) return; // 主进程那边已经收了：静默退出，那次取色按取消算
  desktop = payload.desktop;
  for (const s of payload.shots) {
    const el = document.createElement('img');
    el.className = 'shot';
    el.src = s.dataUrl;
    el.style.left = (s.bounds.x - desktop.x) + 'px';
    el.style.top = (s.bounds.y - desktop.y) + 'px';
    el.style.width = s.bounds.width + 'px';
    el.style.height = s.bounds.height + 'px';
    await el.decode();
    stage.appendChild(el);
    // 原始像素另外留一份画布：放大镜和读数都从它身上取。屏幕上那张 <img> 是按
    // DIP 缩过显示的，拿它算颜色会把相邻像素混在一起
    const cv = document.createElement('canvas');
    cv.width = el.naturalWidth;
    cv.height = el.naturalHeight;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(el, 0, 0);
    shots.push({ cv, ctx, iw: cv.width, ih: cv.height, bounds: s.bounds });
  }
  window.api.pickerReady(); // 图都上屏了，主进程这才把窗口亮出来
}
init();
