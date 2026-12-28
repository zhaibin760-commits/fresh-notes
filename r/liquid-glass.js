// 液态玻璃边缘折射位移图生成器：
// 借鉴 shuding/liquid-glass 与 kube.io 的做法——中间平直不扭曲，只在圆角边缘一圈
// （bezel）根据 pill SDF 法线产生平滑弯曲位移，输出 PNG data URL 给内联 SVG 的 <feImage>

function pillSdf(x, y, cx, cy, bx, by, r) {
  const px = Math.abs(x - cx) - bx;
  const py = Math.abs(y - cy) - by;
  return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - r;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/**
 * 纯函数：生成圆角胶囊（pill）边缘折射位移图（RGBA Uint8ClampedArray）。
 * 中心区域为中性值 (128, 128, 128, 255)，仅在距离边缘 bezel 像素内产生向内的凸透镜偏移。
 */
export function buildBezelMap(width, height, bezel = 12) {
  const w = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const h = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
  const safeBezel = Math.max(1, Number.isFinite(bezel) ? bezel : 12);
  const data = new Uint8ClampedArray(w * h * 4);

  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) / 2;
  const bx = Math.max(0, cx - radius);
  const by = Math.max(0, cy - radius);

  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const idx = (y * w + x) * 4;
      const d = pillSdf(px, py, cx, cy, bx, by, radius);
      const edgeDist = -d;

      let r = 128;
      let g = 128;

      if (edgeDist >= 0 && edgeDist < safeBezel) {
        const t = 1 - edgeDist / safeBezel;
        const mag = t * t * (3 - 2 * t);
        const gx = pillSdf(px + 1, py, cx, cy, bx, by, radius) -
          pillSdf(px - 1, py, cx, cy, bx, by, radius);
        const gy = pillSdf(px, py + 1, cx, cy, bx, by, radius) -
          pillSdf(px, py - 1, cx, cy, bx, by, radius);
        const len = Math.hypot(gx, gy) || 1;
        r = clampByte(128 - (gx / len) * mag * 127);
        g = clampByte(128 - (gy / len) * mag * 127);
      }

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  return { width: w, height: h, data };
}

/**
 * 为 #dock 启用 SVG 边缘折射滤镜；不支持、失败或用户开启减少透明度/动效时静默退回纯 CSS。
 */
export function initDockLiquidGlass() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const root = document.documentElement;
  if (root.dataset.win === 'detach' || root.dataset.refract === 'off') return;

  const dock = document.getElementById('dock');
  const feImage = document.getElementById('dockDispImg');
  if (!dock || !feImage) return;

  const reduceTransparency = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastW = 0;
  let lastH = 0;

  function apply() {
    if (root.dataset.refract === 'off' || reduceTransparency?.matches || reduceMotion?.matches) {
      dock.classList.remove('liquid-refract');
      return;
    }
    try {
      const rect = dock.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width || 130));
      const h = Math.max(1, Math.round(rect.height || 48));
      if (w === lastW && h === lastH && dock.classList.contains('liquid-refract')) return;

      const map = buildBezelMap(w, h, 12);
      const canvas = document.createElement('canvas');
      canvas.width = map.width;
      canvas.height = map.height;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof ImageData === 'undefined') {
        dock.classList.remove('liquid-refract');
        return;
      }
      ctx.putImageData(new ImageData(map.data, map.width, map.height), 0, 0);
      feImage.setAttribute('href', canvas.toDataURL('image/png'));
      lastW = w;
      lastH = h;
      dock.classList.add('liquid-refract');
    } catch {
      dock.classList.remove('liquid-refract');
    }
  }

  apply();

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => apply());
    observer.observe(dock);
  }
  reduceTransparency?.addEventListener?.('change', apply);
  reduceMotion?.addEventListener?.('change', apply);
}
