// Fluent Reveal：柔光跟随鼠标掠过卡片和 dock。
// 矩形在指针落到一个新元素时量一次并缓存，移动过程中只写两个自定义属性
// （原来每帧都要读一次矩形）；凡是会改动布局的时机（滚动、窗口缩放、
// 拖拽落位、整板重建）都调 invalidateReveal 把缓存丢掉
const board = document.getElementById('board');
const dockEl = document.getElementById('dock'); // dock 在 .shell 外面，board 的监听覆盖不到
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let revealEl = null, revealRect = null, revealRaf = 0;
let revealPending = null; // { el, x, y }：一帧内只留最后一个事件

export function invalidateReveal() { revealEl = null; revealRect = null; }

function trackReveal(e, el) {
  if (reduceMotion.matches) return; // 光斑本身就是跟随指针的运动，减少动效档下不跟
  revealPending = { el, x: e.clientX, y: e.clientY };
  if (revealRaf) return;
  revealRaf = requestAnimationFrame(() => {
    revealRaf = 0;
    const p = revealPending;
    if (!p) return;
    // 矩形读必须留在帧内：跨帧停在同一张卡才能命中缓存，
    // 而在同步路径上读会让"指针每帧换一张卡"退化成每个事件一次强制布局
    if (revealEl !== p.el) { revealEl = p.el; revealRect = p.el.getBoundingClientRect(); }
    p.el.style.setProperty('--mx', (p.x - revealRect.left) + 'px');
    p.el.style.setProperty('--my', (p.y - revealRect.top) + 'px');
  });
}

board.addEventListener('mousemove', (e) => {
  const note = e.target.closest('.note');
  if (note) trackReveal(e, note);
});
dockEl.addEventListener('mousemove', (e) => trackReveal(e, dockEl));
board.addEventListener('scroll', invalidateReveal, { passive: true });
