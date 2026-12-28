// 拖拽排序：拖住卡片标题栏移动（pointer 事件自制，不用原生 DnD——原生拖拽幽灵图不可控且丑）。
// 卡片悬浮跟手，其余卡片 FLIP 平滑让位，松手 replaceWith 落位并播放弹性回弹动画，
// 最后按 DOM 顺序持久化。小窗只有一张卡，不接拖拽
import { state, saveNow } from './store.js';
import { invalidateReveal } from './reveal.js';
import { layoutBoard } from './layout.js';

const board = document.getElementById('board');
let drag = null;
let dragRaf = 0;
// 拖拽边缘自动滚动：鼠标拖到 board 上下边缘时自动滚动，方便拖到很远的位置
let edgeScrollRaf = 0;
let edgeScrollDir = 0; // -1 向上, 0 停止, 1 向下
const EDGE_ZONE = 60;  // 触发自动滚动的边缘宽度（px）
const EDGE_MAX_SPEED = 16; // 最大滚动速度（px/帧）

function stopEdgeScroll() {
  if (edgeScrollRaf) { cancelAnimationFrame(edgeScrollRaf); edgeScrollRaf = 0; }
  edgeScrollDir = 0;
}
function tickEdgeScroll() {
  if (!edgeScrollDir || !drag) return;
  board.scrollTop += edgeScrollDir * EDGE_MAX_SPEED;
  edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
}
// 检测鼠标是否在边缘区域，是则启动/调整自动滚动
function checkEdgeScroll(clientY) {
  const br = board.getBoundingClientRect();
  const relY = clientY - br.top;
  let dir = 0;
  if (relY < EDGE_ZONE && board.scrollTop > 0) {
    // 越靠近边缘速度越快：relY=0 时满速，relY=EDGE_ZONE 时 0
    dir = -Math.max(0.3, 1 - relY / EDGE_ZONE);
  } else if (relY > br.height - EDGE_ZONE && board.scrollTop < board.scrollHeight - br.height) {
    const fromBottom = br.height - relY;
    dir = Math.max(0.3, 1 - fromBottom / EDGE_ZONE);
  }
  if (dir !== 0 && edgeScrollDir === 0) {
    edgeScrollDir = dir;
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
  } else if (dir === 0 && edgeScrollDir !== 0) {
    stopEdgeScroll();
  } else if (dir !== 0) {
    edgeScrollDir = dir; // 调整速度
  }
}

// 按可见卡的新顺序重排：拆出去的卡不在 DOM 里，但也不能丢——它们占着原来的槽位，
// 可见卡只在空出来的槽位之间换序，否则一次拖拽就能把小窗里的卡挪位或挤掉
export function reorderFromDom() {
  const byId = new Map(state.notes.map((x) => [x.id, x]));
  const visible = [...board.querySelectorAll('.note')].map((elm) => byId.get(elm.dataset.id));
  if (visible.some((x) => !x)) return false;
  const shown = new Set(visible.map((x) => x.id));
  let i = 0;
  const next = state.notes.map((x) => (shown.has(x.id) ? visible[i++] : x));
  const changed = next.some((x, k) => x.id !== state.notes[k].id);
  state.notes = next;
  return changed;
}

// FLIP：先记录旧位置，cb 改变布局后反向位移再过渡回 0，让位动画化。
// 读和写各自成批：原来每个元素都要 void getBoundingClientRect() 顶一次同步布局，
// 卡片一多、拖动中目标一变，就是每帧 N 次重排
function flipOthers(cb) {
  const els = [...board.querySelectorAll('.note')];
  const first = els.map((el) => el.getBoundingClientRect());
  cb();
  const last = els.map((el) => el.getBoundingClientRect());
  const moved = [];
  els.forEach((el, i) => {
    if (el.classList.contains('dragging-fixed')) return;
    const dx = first[i].left - last[i].left, dy = first[i].top - last[i].top;
    if (!dx && !dy) return;
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    moved.push(el);
  });
  if (!moved.length) return;
  void board.offsetWidth; // 一次同步回流让全部反向位移落地
  for (const el of moved) {
    el.style.transition = 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = '';
    el.addEventListener('transitionend', () => { el.style.transition = ''; }, { once: true });
  }
}

function endDrag() {
  if (!drag) return;
  stopEdgeScroll(); // 停止边缘自动滚动
  if (drag.started) {
    const el = drag.el;
    el.classList.remove('dragging-fixed');
    el.style.left = el.style.top = el.style.width = '';
    drag.ph.replaceWith(el);
    layoutBoard(); // 落位后重新排队：el 的坐标由布局写回槽位
    invalidateReveal(); // 落位后所有卡片位置都变了，缓存的 Reveal 矩形作废
    // 弹性落位：过冲曲线回弹一下再停稳
    el.classList.add('drop-pop');
    el.addEventListener('animationend', () => el.classList.remove('drop-pop'), { once: true });
    if (reorderFromDom()) saveNow();
  }
  drag = null;
}

// 拖拽跟手：一次 pointermove 里要做 elementFromPoint 命中测试 + 读矩形，
// 而高刷新率鼠标的 pointermove 比屏幕刷新还密，限到每帧一次
function moveDrag(e) {
  checkEdgeScroll(e.clientY); // 拖到边缘自动滚动
  if (!drag.started) {
    // 位移超过阈值才算开始拖，避免误伤普通点击
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
    drag.started = true;
    const el = drag.el, r = drag.rect;
    // 入场动画类必须在拖拽前摸掉：松手时卡片会被重新插入 DOM，元素再入文档会
    // 重启它身上的 CSS 动画——pop-in 带着"延迟 + 从透明起步"再播一遍，
    // 观感就是卡片落位后先消失再浮现（删除路径的 remove('pop-in') 同理）
    el.classList.remove('pop-in');
    drag.offsetX = drag.startX - r.left;
    drag.offsetY = drag.startY - r.top;
    const ph = document.createElement('div');
    ph.className = 'note-placeholder';
    ph.style.height = r.height + 'px';
    board.insertBefore(ph, el);
    drag.ph = ph;
    el.classList.add('dragging-fixed');
    el.style.width = r.width + 'px';
    layoutBoard(); // 占位框换成"在位"成员，坐标由布局写给它
  }
  // 悬浮跟手
  drag.el.style.left = (e.clientX - drag.offsetX) + 'px';
  drag.el.style.top = (e.clientY - drag.offsetY) + 'px';
  // 换位判据：槽位边界线，不用鼠标也不用"越过目标卡中心"。
  // 历史坑一：拿鼠标和目标卡比上下半区，左右相邻/斜角相邻都算不对；
  // 历史坑二："幽灵中心越过目标卡中心"看似重叠过半，等宽卡上中心对中心 = 完全盖住，
  // 要推一整张卡才触发，就是"右切左非常难判定"的根源。
  // 正解：相邻两个槽位中心的连线中点才是触发线——此刻两卡恰好重叠一半，
  // 左右/斜角/任意方向都成立。序列里必须含占位框自己（它占着一个槽），
  // 剔除它会让它前后的两张卡错配成邻居，边界线跑到下一行去。
  // 坐标全部读布局写好的 style.left/top（终点），不受 FLIP 过渡动画中间值干扰；
  // 幽灵是视口坐标，减去 board 左上角、加回滚动量换算进布局空间再比
  const gr = drag.el.getBoundingClientRect();
  // 其余卡的位置读布局写好的 style.left/top，不读 getBoundingClientRect：
  // 让位动画（0.25s 过渡）播放中 rect 是半路上的中间值，拿它判换位会形成死循环——
  // 刚换位的卡动画途中"中心"又越过幽灵中心 → 判定换回 → 再触发换位，
  // 观感就是卡片左右反复横跳、永远落不了位。layout 写的坐标是终点，落笔即稳定。
  // 幽灵是视口坐标，换算进布局空间（减去 board 左上角、加回滚动量）再比
  const br = board.getBoundingClientRect();
  const gx = gr.left + gr.width / 2 - br.left + board.scrollLeft;
  const gy = gr.top + gr.height / 2 - br.top + board.scrollTop;
  const others = [...board.querySelectorAll('.note:not(.dragging-fixed)')]
    .filter((el) => !el.classList.contains('search-hidden'));
  // 槽位序列 = 卡片 + 占位框，按 DOM 顺序（与布局摆放顺序一致）。
  // 期望下标 = 幽灵中心已越过的边界线数：边界 i 是第 i、i+1 个槽位中心的连线中点，
  // 越过它 = 幽灵该排到它后面。正好压在线上不算越过（0.5px 容差），避免边界振荡；
  // 换位后边界线几乎原地不动（槽位几何由网格决定），想换回得重新推过同一条线，天然不来回翻
  const seq = [...board.querySelectorAll('.note:not(.dragging-fixed), .note-placeholder')]
    .filter((el) => !el.classList.contains('search-hidden'));
  let index = 0;
  for (let i = 0; i + 1 < seq.length; i++) {
    const a = seq[i], b = seq[i + 1];
    const bx = (parseFloat(a.style.left) + parseFloat(a.style.width) / 2
      + parseFloat(b.style.left) + parseFloat(b.style.width) / 2) / 2;
    const by = (parseFloat(a.style.top) + a.offsetHeight / 2
      + parseFloat(b.style.top) + b.offsetHeight / 2) / 2;
    if (by < gy - 0.5 || (Math.abs(by - gy) <= 0.5 && bx < gx - 0.5)) index++;
  }
  // 当前位置：DOM 里排在占位框前面的卡片数。与期望一致就不动（也是天然的防抖）
  const otherSet = new Set(others);
  let cur = 0;
  for (const child of board.children) {
    if (child === drag.ph) break;
    if (otherSet.has(child)) cur++;
  }
  if (index !== cur) {
    flipOthers(() => {
      board.insertBefore(drag.ph, others[index] || null);
      layoutBoard(); // 占位框换了槽位，其余卡片的新位置由布局算出，FLIP 才有"后"可读
    });
  }
}

window.addEventListener('pointermove', (e) => {
  if (!drag || e.isPrimary === false) return; // 第二根手指不该抢过拖拽
  drag.ev = e;
  if (dragRaf) return;
  dragRaf = requestAnimationFrame(() => {
    dragRaf = 0;
    if (drag) moveDrag(drag.ev);
  });
});
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

// 由 card.js 的 makeCard 在构建标题栏时调用
export function registerDraggable(head, el, note, isDetach) {
  if (isDetach) return; // 小窗只有一张卡，不接拖拽
  // 拖拽把手：只有标题栏，不影响勾选、正文编辑和颜色/删除按钮
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.isPrimary === false) return;
    if (e.target.closest('.dot, .del, .chk, .pop, .fold')) return;
    e.preventDefault();
    try { head.setPointerCapture(e.pointerId); } catch { /* 部分指针类型不支持 */ }
    drag = { el, id: note.id, startX: e.clientX, startY: e.clientY,
      rect: el.getBoundingClientRect(), started: false,
      ph: null, offsetX: 0, offsetY: 0 };
  });
}
