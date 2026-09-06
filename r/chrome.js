// 窗口外框：标题栏三个键、右下角缩放手柄、全局快捷键、从任务栏恢复。
// 全部按"发起这条消息的窗口"作用于主进程那边的对应窗口，主板和小窗共用这套
import { state, saveChecked } from './store.js';
import { createItem } from './board.js';

const shell = document.querySelector('.shell'); // 恢复时的 scale 弹入动画动它
const pinBtn = document.getElementById('pinBtn');
const minBtn = document.getElementById('minBtn');
const closeBtn = document.getElementById('closeBtn');
const isDetach = !!state.cardId;

// 小窗的关闭键语义不是"退出应用"而是"把这张卡送回板上"，文案要跟着改，
// 否则用户以为点了就丢内容
if (isDetach) {
  closeBtn.title = '回流到板';
  closeBtn.setAttribute('aria-label', '回流到便签板');
}

let pinned = false;
pinBtn.onclick = () => {
  pinned = !pinned;
  pinBtn.classList.toggle('on', pinned);
  // 按下态原本只有一个 CSS 类，读屏器拿不到"当前是否已置顶"
  pinBtn.setAttribute('aria-pressed', String(pinned));
  window.api.pin(pinned);
};
minBtn.onclick = () => {
  // 透明窗口 DWM 不播最小化动画，自己用 CSS 做：缩小+下移+淡出，结束后再 minimize
  shell.classList.remove('minimizing');
  void shell.offsetWidth;
  shell.classList.add('minimizing');
};
// 最小化动画结束后才让主进程真正 minimize（此时窗口已透明，DWM 动画不可见）
shell.addEventListener('animationend', (e) => {
  if (e.animationName === 'shell-minimize') window.api.minimize();
  if (e.animationName === 'shell-restore') shell.classList.remove('restoring');
});
// 关闭前把防抖中未落盘的内容立刻写盘，避免丢失最后 300ms 的输入
closeBtn.onclick = async () => {
  if (await saveChecked()) window.api.close();
};

// 键盘路径：Ctrl+N 新建便签、Ctrl+T 新建待办（Esc 收面板在 settings.js）。
// 小窗不建新卡——新卡不属于这张窗，建出来会是看不见的孤儿
if (!isDetach) {
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); createItem('note'); }
    else if (k === 't') { e.preventDefault(); createItem('todo'); }
  });
}

// 右下角拖拽缩放窗口（pointer capture：鼠标甩出窗口外也能持续跟踪）
const handle = document.getElementById('resizeHandle');
let resizing = null;
handle.addEventListener('pointerdown', (e) => {
  if (e.isPrimary === false) return;
  resizing = {
    x: e.screenX, y: e.screenY,
    w: window.outerWidth, h: window.outerHeight,
  };
  try { handle.setPointerCapture(e.pointerId); } catch { /* 部分指针类型不支持 */ }
  e.preventDefault();
});
handle.addEventListener('pointermove', (e) => {
  if (!resizing) return;
  // rAF 节流：拖动时 pointermove 频率远高于屏幕刷新，
  // 每次 IPC + setBounds 都会触发 DWM 重合成，限到每帧一次
  resizing.dx = e.screenX - resizing.x;
  resizing.dy = e.screenY - resizing.y;
  if (resizing.raf) return;
  resizing.raf = requestAnimationFrame(() => {
    resizing.raf = null;
    window.api.resize(resizing.w + resizing.dx, resizing.h + resizing.dy);
  });
});
const stopResize = () => {
  if (resizing && resizing.raf) cancelAnimationFrame(resizing.raf);
  resizing = null;
};
handle.addEventListener('pointerup', stopResize);
handle.addEventListener('pointercancel', stopResize);

// 从任务栏恢复：主进程直接发通知，渲染端做 CSS scale 弹入（无延迟）
window.api.onRestored(() => {
  // 清除最小化按钮 hover 残留：短暂禁用指针事件，避免恢复后按钮还亮着
  minBtn.style.pointerEvents = 'none';
  setTimeout(() => { minBtn.style.pointerEvents = ''; }, 350);
  shell.classList.add('restoring');
  shell.classList.remove('minimizing');
});
