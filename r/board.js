// 便签板编排层：该显示哪些卡、挂载/重排调度、删除/拆出的状态修改。
// 卡片 DOM 构建和上色在 card.js，拖拽在 dnd.js，Reveal 柔光在 reveal.js，
// 逐行瀑布流布局（绝对定位）在 layout.js。
import { COLORS } from './palette.js';
import { state, saveNow, moveToTrash, restoreFromTrash } from './store.js';
import { makeCard, paintNoteColors, syncChk, syncFold, autoCollapseLongNotes, setJustAdded, setStaggerAll } from './card.js';
export { restyleNotes } from './card.js'; // main.js / settings.js 从这里取，保持原导入路径
import { invalidateReveal } from './reveal.js';
import { layoutBoard, scheduleVisibilityUpdate } from './layout.js';
import { showToast, notify, setUndo } from './ui.js';

const board = document.getElementById('board');
const isDetach = !!state.cardId;
let detachCloseTimer = null; // 小窗里删卡的"稍后收窗"，撤销要能取消它

// ---------- 搜索过滤 ----------
// 不匹配的卡直接隐藏（.search-hidden { display: none }），命中的保留并高亮关键词
let searchQuery = '';
const searchWrap = document.getElementById('searchWrap');
const searchInput = document.getElementById('searchInput');
const searchBtn = document.getElementById('searchBtn');

function applySearchFilter() {
  const q = searchQuery.trim().toLowerCase();
  // Map 索引：每张卡一次 find 全表扫是 O(N²)，便签多了每敲一键都卡
  const byId = new Map(state.notes.map((x) => [x.id, x]));
  board.querySelectorAll('.note').forEach((el) => {
    const body = el.querySelector('.body');
    const n = byId.get(el.dataset.id);
    if (!q || !n) {
      el.classList.remove('search-hidden');
      if (n) el.classList.toggle('collapsed', !!n.collapsed && !state.cardId);
      if (body.dataset.hl === '1') {
        body.textContent = n ? n.text : body.textContent;
        delete body.dataset.hl;
      }
      return;
    }
    const matched = n.text.toLowerCase().includes(q);
    el.classList.toggle('search-hidden', !matched);
    if (matched) {
      // 搜索命中时临时展开视觉（不改 n.collapsed），避免第 3 行之后的关键词高亮被遮住
      el.classList.remove('collapsed');
      // 每次都重新高亮：搜索词可能变了，不能靠 dataset.hl 跳过。
      // 用文本节点拼装而不是 innerHTML 替换：先转义再跑正则会把 "&amp;" 这类实体
      // 本身当成匹配对象（搜 "amp" 时），mark 插进实体中间就是畸形 HTML（XSS 面也大）
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      body.textContent = '';
      let last = 0, m;
      while ((m = regex.exec(n.text))) {
        if (m.index > last) body.appendChild(document.createTextNode(n.text.slice(last, m.index)));
        const mark = document.createElement('mark');
        mark.textContent = m[0];
        body.appendChild(mark);
        last = m.index + m[0].length;
        if (!m[0].length) regex.lastIndex++; // 空匹配防死循环（q 已判非空，理论上到不了）
      }
      if (last < n.text.length) body.appendChild(document.createTextNode(n.text.slice(last)));
      body.dataset.hl = '1';
    } else {
      el.classList.toggle('collapsed', !!n.collapsed && !state.cardId);
      if (body.dataset.hl === '1') {
        // 之前匹配现在不匹配了，恢复纯文本
        body.textContent = n.text;
        delete body.dataset.hl;
      }
    }
  });
  // 卡片的显隐变了，占位要重排（藏起来的不再占位，放出来的要补进队伍）
  layoutBoard();
}

function openSearch() {
  searchWrap.classList.add('open');
  searchBtn.setAttribute('aria-expanded', 'true');
  searchInput.focus();
}
function closeSearch() {
  searchQuery = '';
  searchInput.value = '';
  searchWrap.classList.remove('open');
  searchBtn.setAttribute('aria-expanded', 'false');
  applySearchFilter();
}

// ---------- 该显示哪些卡 ----------
// 主板：拆出去的卡由小窗渲染，这里必须过滤掉，否则同一张卡两个窗口同时可编辑。
// 小窗：只渲染 ?card=id 那一张
function visibleNotes() {
  if (isDetach) return state.notes.filter((n) => n.id === state.cardId);
  return state.notes.filter((n) => !n.detached);
}

// ---------- 窗口缩放 ----------
let fitRaf = 0;
window.addEventListener('resize', () => {
  // rAF 节流：拖动缩放时 resize 触发次数远高于屏幕刷新率
  if (fitRaf) return;
  fitRaf = requestAnimationFrame(() => { fitRaf = 0; layoutBoard(); invalidateReveal(); });
});
// 滚动时更新虚拟滚动可见性：rAF 节流在 layout.js 内部
board.addEventListener('scroll', scheduleVisibilityUpdate);

// ---------- 拆出 / 收回 ----------
// 先落盘再建窗：主进程要从内存副本里查这张卡，小窗也是从磁盘读数据起步。
// 两条 invoke 走同一条 IPC 队列，顺序有保证
function detachNote(n) {
  if (n.detached) return;
  n.detached = true;
  render();
  saveNow();
  // 建窗失败要连标记一起回滚：只处理 ok===false 的话，主进程那边抛异常
  // （invoke 变 rejected）就没人回滚了——标记留在盘上、又没有任何窗口显示它，
  // 这张卡等于凭空从板上消失，一直到下次重开机
  const rollback = () => {
    delete n.detached; // 约定"没有这个键 = 没拆出"，写个 false 会跟着存进盘
    render();
    saveNow();
    notify('小窗没能建起来');
  };
  window.api.detachCard(n.id).then((ok) => { if (!ok) rollback(); }, rollback);
}

// ---------- 删除 / 撤销 ----------
// 先播缩小淡出，结束后真正移除并留一份可撤销。
// 主板看不到拆出的卡（visibleNotes 已过滤），所以"删的是小窗里那张"= 这个窗自己
// 在删它显示的唯一一张卡，收窗逻辑在下面的 wasDetached 分支
function deleteNote(el, n) {
  if (el.classList.contains('removing')) return; // 防连点
  el.classList.remove('pop-in');
  el.classList.add('removing');
  const what = n.kind === 'todo' ? '一条待办' : '一张便签';
  const wasDetached = !!n.detached;
  setTimeout(() => {
    moveToTrash(n); // 软删除：移入回收站，30 天后自动清理
    render();
    // 撤销就是从回收站恢复这张卡，同时取消小窗的收窗定时器
    setUndo(() => { clearTimeout(detachCloseTimer); restoreFromTrash(n.id, wasDetached); render(); });
    showToast('已删除' + what + '（可在回收站恢复）', true, 4000);
    // 删的是拆出去的卡 = 这个窗自己的全部内容。当场收窗会把提示条连同撤销入口
    // 一起关掉，等于没有撤销；等提示条自己消失之后再收这个空壳窗
    if (wasDetached) detachCloseTimer = setTimeout(() => window.api.closeDetached(n.id), 4200);
  }, 180);
}

// ---------- 渲染 ----------
function render() {
  // 整板重建会把滚动位置清零：滚到中间删一张卡就跳回顶部，重建前后保住它
  const keepScroll = board.scrollTop;
  board.innerHTML = '';
  const shown = visibleNotes();
  if (!shown.length) {
    // 小窗里的卡被别处删掉了：不留"点右下角新建"这种指向不存在元素的提示
    if (!isDetach) {
      board.innerHTML = '<div class="empty">'
        + '<svg class="empty-icon" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8l-4 4V5z"/><path d="M8 8h8M8 12h5"/></svg>'
        + '<div class="empty-title">还没有便签</div>'
        + '<div class="empty-hint">点右下角 + 新建便签或待办</div>'
        + '</div>';
    }
    return;
  }
  // DocumentFragment 离线构建，一次性挂载，避免逐张 append 触发多次重排
  const frag = document.createDocumentFragment();
  shown.forEach((n, idx) => frag.appendChild(makeCard(n, idx, isDetach, deleteNote, detachNote)));
  board.appendChild(frag);
  layoutBoard(); // 新一批卡片先摆好位，滚动高度才正确，再恢复滚动位置
  board.scrollTop = keepScroll;
  invalidateReveal(); // 卡片全部换了一批，缓存的 Reveal 矩形不再属于任何现存元素
  applySearchFilter(); // 重建后恢复搜索变暗状态
}

// 收到别的窗口的数据后尽量就地改，不重建：正在输入的卡片被 render() 拆掉的话，
// 焦点和光标就没了（小窗里编辑、主板同时收到同步，是最常见的撞车路径）
function syncDom() {
  const shown = visibleNotes();
  const els = [...board.querySelectorAll('.note')];
  if (els.length !== shown.length || els.some((el, i) => el.dataset.id !== shown[i].id)) {
    render(); // 可见卡集合或顺序变了，重排比逐个搬 DOM 更可靠
    return;
  }
  shown.forEach((n, i) => {
    const el = els[i];
    el.classList.toggle('todo', n.kind === 'todo');
    el.classList.toggle('done', !!n.done);
    const isCollapsed = !!n.collapsed && !state.cardId;
    el.classList.toggle('collapsed', isCollapsed);
    const chk = el.querySelector('.chk');
    if (chk) syncChk(chk, n);
    const fold = el.querySelector('.fold');
    if (fold) syncFold(fold, n);
    const body = el.querySelector('.body');
    if (body) body.contentEditable = isCollapsed ? 'false' : 'plaintext-only';
    // 正在编辑的这张不重写 textContent：会把光标甩到开头
    if (body && document.activeElement !== body && body.textContent !== n.text) {
      body.textContent = n.text;
    }
    paintNoteColors(el, n);
  });
  invalidateReveal();
  applySearchFilter();
}

// 数据装载完成后的首次上板
function mount() {
  setStaggerAll(true); // 首次加载：所有卡片依次浮现
  render();
  setStaggerAll(false);
  if (!isDetach && autoCollapseLongNotes(board)) {
    layoutBoard();
    saveNow();
  }
}

function createItem(kind) {
  const id = Date.now() + '-' + (state.seq++);
  state.notes.unshift({ id, text: '', color: state.notes.length % COLORS.length, kind, done: false });
  setJustAdded(id);
  render();
  setJustAdded(null);
  saveNow();
  const first = board.querySelector('.note .body');
  if (first) first.focus();
}
document.getElementById('addNote').onclick = () => createItem('note');
document.getElementById('addTodo').onclick = () => createItem('todo');

// 搜索：放大镜点开/收起，Esc 收起并还焦，输入实时过滤（小窗里 searchWrap 被 CSS 隐藏）
if (searchBtn && !isDetach) {
  searchBtn.onclick = () => {
    if (searchWrap.classList.contains('open')) closeSearch();
    else openSearch();
  };
  // Ctrl+F 直接开搜索，对齐浏览器习惯（小窗没有搜索框，不接线）
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openSearch();
    }
  });
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    applySearchFilter();
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSearch(); searchBtn.focus(); }
  });
}

// 搜索模式下点击便签正文：退出搜索并聚焦编辑（搜索时 body 是只读的）
board.addEventListener('click', (e) => {
  if (searchQuery && e.target.closest('.body')) {
    closeSearch();
    const body = e.target.closest('.body');
    setTimeout(() => body.focus(), 0);
    return;
  }
  // 点击看板空白处时主动失焦当前编辑中的卡片，确保长便签可靠触发自动收起
  if (!e.target.closest('.note')) {
    const active = document.activeElement;
    if (active && active.classList?.contains('body') && board.contains(active)) active.blur();
  }
});

export { createItem, mount, syncDom };
