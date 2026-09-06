// 纯色彩层：色板常量 + 换算 + 对比度闸门。这里不认识 DOM，
// 所有"往元素上写颜色"的活都在 store/board 里做，方便单测和跨窗口复用

// 色板：多彩方案（蓝/绿/紫/橙/黄）
export const COLORS = ['#cfe8ff', '#cdefdf', '#e2dbff', '#ffe0d1', '#fbf3c4'];
// 深色不能用同一套粉彩压暗：亮度掉下来彩度跟着塌，实测是发灰的脏色。
// 用 Radix Colors 暗色阶 step 6（比 step 5 亮一档，step 5 在深底+半透下颜色身份还是弱）。
// lineup 是 sky/mint/iris/plum/grass —— orange/amber 低阶是棕色和橄榄色，深色卡上不清新。
// 按位与浅色五组粉彩一一对应。
export const DARK_TINTS = ['#144f7a', '#00544f', '#373a82', '#5d2a60', '#2a5333'];
// 色点取同色相 step 11（官方把 11~12 定义为小尺寸/文字档）：step 9 是纯色底档，
// 14px 的点上 iris/plum 会暗到看不见
export const DARK_DOTS = ['#75c7f0', '#58d5ba', '#9eb1ff', '#e796f3', '#71d083'];
// 勾选框的"本卡色相浓版"：浅档取 Radix 浅色阶 step 11（官方语义 = 小图标/文字档，
// 按位对应上面五组粉彩的 sky/mint/iris/orange/amber），深档直接用 DARK_DOTS（step 11 深色阶）。
// 值是从 @radix-ui/colors 包里读的，不是手打的
export const CHECK_STRONG = ['#00749e', '#027864', '#5753c6', '#cc4e00', '#ab6400'];
// 单色模式强调色板（FAB/便签整体变色；便签浅底由 color-mix 自动生成）
export const ACCENTS = ['#5a94e8', '#3ab5b0', '#4caf7d', '#9181e0', '#e87ba0', '#e8965a', '#e8746e', '#7d9ab5'];

const INK_RGB = [20, 26, 32];   // = #141a20
const WHITE_RGB = [255, 255, 255];

export function hexToRgb(s) {
  const m = /^#?([0-9a-f]{3,8})$/i.exec(String(s).trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 4 || h.length === 8) h = h.slice(0, h.length - (h.length === 4 ? 1 : 2));
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (h.length !== 6) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
// WCAG 相对亮度：正文色的对比度就是按它算的，所以闸门也用它，两边可对得上
function relLum(c) {
  const f = (v) => (v /= 255, v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
const mixRgb = (a, b, p) => [0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p));
export const rgbHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

// 画在染色底上的前景不能写死白：拾色器选到 #ffe9a8 这类近白色时白勾直接看不见。
// 按 Material 3 的 on-X 规则取白和深墨里对比度更高的那个，深色那档用本应用一贯的
// slate 墨色而不是纯黑。
export function inkOn(bg) {
  const lb = relLum(bg);
  const ratio = (l) => (Math.max(l, lb) + 0.05) / (Math.min(l, lb) + 0.05);
  return ratio(1) > ratio(relLum(INK_RGB)) ? '#ffffff' : rgbHex(INK_RGB);
}

// ---------- 单色卡底的明度闸门 ----------
// CSS 里写死的 color-mix 比例只管好看，不管自定义色：拾色器可以填 #ffffff，
// 42% 混出来是一张浅灰卡，深底上那套近白正文直接掉到 3.8:1（实测）。
// 允许区间取"预设八色按同比例混出来的明度范围"：预设一律原样通过，
// 只有比预设更亮（深档）或更暗（浅档）的自定义色才被收回边界，
// 收回时只动混色比例，色相不变，所以不会把主题色洗成灰。
// 两档各自的"混色基准底 + 预设比例"配成一条，避免 monoTint 里两处同样的三元取值
const MONO = {
  dark: { base: [33, 34, 37], p: 0.42 },   // base = 深档 --tint-mix
  light: { base: [255, 255, 255], p: 0.45 },
};

export function monoTint(accent, dark) {
  const { base, p: p0 } = MONO[dark ? 'dark' : 'light'];
  const at = (p) => mixRgb(accent, base, p);
  // 区间端点由预设实算，不写死常数，将来调色板换了不会和闸门脱节
  const presetL = ACCENTS.map((a) => relLum(mixRgb(hexToRgb(a), base, p0)));
  const bound = dark ? Math.max(...presetL) : Math.min(...presetL);
  const inBand = (p) => { const l = relLum(at(p)); return dark ? l <= bound : l >= bound; };
  if (inBand(p0)) return rgbHex(at(p0));
  // p=0 就是 --tint-mix 本身（深档最暗、浅档最亮），必在区间内，二分找还能守住的最大比例
  let lo = 0, hi = p0;
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (inBand(mid)) lo = mid; else hi = mid; }
  return rgbHex(at(lo));
}

// 勾选底不能直接用 --accent：#5a94e8 上白勾只有 3.07，换深墨又和中蓝糊成一片
// （就是原来"看着脏"的原因）。按 M3 的 tone 配对分档 —— 浅档压深配白勾、
// 深档提亮配深墨，色相不动所以换主题色照样跟手。多彩档不用这个值（走 --chk-c）。
export function chkFill(accent, dark) {
  return dark ? mixRgb(WHITE_RGB, accent, 0.30) : mixRgb(accent, INK_RGB, 0.70);
}
