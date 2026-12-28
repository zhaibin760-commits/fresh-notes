// 卡片构建与上色：纯 DOM 层，不修改 state.notes、不触发整板重渲染。
// 删除/拆出这类改变可见卡集合的动作通过回调交给 board.js（编排层），
// 避免 card → board 的循环依赖
import { COLORS, DARK_TINTS, DARK_DOTS, CHECK_STRONG, hexToRgb, rgbHex, inkOn } from './palette.js';
import { state, resolvedAppearance, saveNow, saveSoon } from './store.js';
import { registerDraggable } from './dnd.js';
import { invalidateReveal } from './reveal.js';
import { scheduleLayout } from './layout.js';

const board = document.getElementById('board');
let justAddedId = null; // 只有新建的卡片播放入场动画
let staggerAll = false; // 首次加载时所有卡片依次浮现

export function setJustAdded(id) { justAddedId = id; }
export function setStaggerAll(v) { staggerAll = v; }

// ---------- 上色 ----------
// 色板按当前深浅档取：深色底用 Radix 暗色阶 step 5，色点用同色相 step 11
function paletteTints() { return resolvedAppearance() === 'dark' ? DARK_TINTS : COLORS; }
function paletteDots() { return resolvedAppearance() === 'dark' ? DARK_DOTS : COLORS; }
function selIndex(n) { return n.color % COLORS.length; }

// 主题/深浅档变化时只就地更新颜色和状态，绝不重建 DOM：render() 会把卡片连
// contentEditable 一起拆掉，正在打字时等于把焦点和光标弄丢
export function restyleNotes() {
  const byId = new Map(state.notes.map((x) => [x.id, x]));
  board.querySelectorAll('.note').forEach((el) => {
    const n = byId.get(el.dataset.id);
    if (n) paintNoteColors(el, n);
  });
  invalidateReveal(); // 密度档位会改动卡片尺寸，缓存的矩形不能再用了
  scheduleLayout(); // 密度/字号变了卡片高度也变，后面的卡要跟着重排
}

// 一张卡片身上的颜色全在这里落：卡片底、色点、选中环、勾选框。切主题 / 点色点 / 新建
// 都只走这一个函数，少一处就会错位（之前就是卡片换了色、勾还留着上一个色）
export function paintNoteColors(el, n) {
  const on = selIndex(n);
  const theme = state.theme;
  // 底色只写 --tint-c（.tint 拿它做 background-color），换色能平滑过渡，也不会像
  // background 简写那样把纸面高光那层 background-image 冲掉。单色档给 var 引用，
  // 这样改主题色时不用回来重写这一行，CSS 自己跟着令牌动
  el.querySelector('.tint').style.setProperty('--tint-c',
    theme.mode === 'mono' ? 'var(--mono-tint)' : paletteTints()[on]);
  const dots = paletteDots();
  el.querySelectorAll('.dots .dot').forEach((d, i) => {
    d.style.background = dots[i % dots.length];
    // DARK_DOTS 是这五组粉彩的同色相饱和版，正好拿来当选中环
    d.style.setProperty('--dot-ring', DARK_DOTS[i % DARK_DOTS.length]);
    d.classList.toggle('on', i === on);
    d.setAttribute('aria-pressed', String(i === on));
  });
  // 勾选框跟本卡色相走，不吃全局 --accent：那是"单色模式选的颜色"，多彩档下用它
  // 等于在蜜桃卡上顶一个蓝勾。单色档不设这两个变量，让 CSS 回落到 --chk-fill
  if (theme.mode === 'mono') {
    el.style.removeProperty('--chk-c');
    el.style.removeProperty('--chk-ink-c');
    return;
  }
  const strong = hexToRgb((resolvedAppearance() === 'dark' ? DARK_DOTS : CHECK_STRONG)[on]);
  el.style.setProperty('--chk-c', rgbHex(strong));
  el.style.setProperty('--chk-ink-c', inkOn(strong));
  // 搜索高亮下划线也跟本卡色相走，单色档回落 CSS var(--accent)
  el.style.setProperty('--hl-c', rgbHex(strong));
}

// ---------- 卡片部件 ----------
// 色点行：多彩时可见，单色时由 CSS [data-mode="mono"] 整行隐藏。
// 一直建、只切显隐——增删节点会打断正在进行的拖拽排序，也没必要
function makeDots(el, n) {
  const row = document.createElement('div');
  row.className = 'dots';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', '便签颜色');
  for (let i = 0; i < COLORS.length; i++) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'dot';
    d.title = '换成这个颜色';
    d.setAttribute('aria-label', '换成第 ' + (i + 1) + ' 号颜色');
    d.onclick = () => {
      if (selIndex(n) === i) return;
      n.color = i;
      paintNoteColors(el, n); // 就地更新：底色、色点、勾选框一起换，不重建 DOM 不丢焦点
      // 颜色/勾选这类非文本改动不等防抖就落盘：多窗口同步是"整份数组后者覆盖前者"，
      // 接收端只保得住正在输入那张卡的文字，防抖窗口里被别的窗口的旧快照回退一次，
      // 用户看到的就是"勾了自己又弹回去"，而且那次回退还会被写进盘
      saveNow();
    };
    row.appendChild(d);
  }
  return row;
}

// 完成态的按钮文案与按压态：建卡时和别处改动 done 后都走这里，少一处就是勾和读屏器不一致
export function syncChk(chk, n) {
  const t = n.done ? '标记为未完成' : '标记为已完成';
  chk.title = t;
  chk.setAttribute('aria-label', t);
  chk.setAttribute('aria-pressed', String(!!n.done));
  chk.classList.toggle('on', !!n.done);
}

// 待办勾选框：完成态只切 .done / .on 两个类，样式（换淡字色 + 删除线）全在 CSS
function makeChk(el, n) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chk';
  b.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>';
  syncChk(b, n);
  b.onclick = () => {
    n.done = !n.done;
    el.classList.toggle('done', n.done);
    syncChk(b, n);
    saveNow(); // 见 makeDots：勾选这类改动不等防抖，否则会被别的窗口的旧快照回退
  };
  return b;
}

// 长便签阈值：超过 3 行或 60 字，或渲染高度超过常规卡片阈值，失焦时自动收起
const AUTO_COLLAPSE_LINES = 3;
const AUTO_COLLAPSE_CHARS = 60;
const AUTO_COLLAPSE_MIN_HEIGHT = { compact: 78, standard: 102, roomy: 134 };
// 记录用户手动展开过的卡片 id：一旦手动展开，失焦就不再自动收起，必须手动收回
const manuallyExpanded = new Set();

export function isLongText(text) {
  const value = String(text || '');
  if (!value.trim()) return false;
  return value.length > AUTO_COLLAPSE_CHARS || value.split(/\r?\n/).length > AUTO_COLLAPSE_LINES;
}

function isVisuallyTall(body) {
  const density = document.documentElement?.dataset?.density || 'standard';
  const threshold = AUTO_COLLAPSE_MIN_HEIGHT[density] || AUTO_COLLAPSE_MIN_HEIGHT.standard;
  return Number.isFinite(body.scrollHeight) && body.scrollHeight > threshold;
}

// 启动时把已有的长卡片（未折叠）自动收起成常规高度，返回是否有卡片被收起
export function autoCollapseLongNotes(container) {
  const els = container ? container.querySelectorAll('.note') : [];
  let changed = false;
  for (const el of els) {
    const id = el.dataset?.id;
    const n = state.notes.find((x) => x.id === id);
    if (!n || n.collapsed || manuallyExpanded.has(n.id)) continue;
    const body = el.querySelector('.body');
    if (!body) continue;
    const text = body.innerText || body.textContent || n.text || '';
    if (!isLongText(text) && !isVisuallyTall(body)) continue;
    n.collapsed = true;
    el.classList.add('collapsed');
    body.contentEditable = 'false';
    const fold = el.querySelector('.fold');
    if (fold) syncFold(fold, n);
    changed = true;
  }
  return changed;
}

function setCollapsed(el, body, n, collapsed, { manual = false } = {}) {
  if (collapsed) {
    n.collapsed = true;
    manuallyExpanded.delete(n.id);
  } else {
    delete n.collapsed;
    if (manual) manuallyExpanded.add(n.id);
  }
  el.classList.toggle('collapsed', !!n.collapsed);
  body.contentEditable = n.collapsed ? 'false' : 'plaintext-only';
  const fold = el.querySelector('.fold');
  if (fold) syncFold(fold, n);
  scheduleLayout();
  saveNow();
}

// 折叠/展开按钮文案与按压态：建卡与多窗口同步都走这里
export function syncFold(btn, n) {
  const folded = !!n.collapsed;
  const label = folded ? '展开' : '收起';
  btn.title = label;
  btn.setAttribute('aria-label', folded ? '展开这张卡片' : '收起这张卡片');
  btn.setAttribute('aria-expanded', String(!folded));
  btn.classList.toggle('on', folded);
}

// 折叠按钮：只把长卡片收成第一行摘要，不影响内容和独立小窗
function makeFold(el, n, body) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'fold';
  b.innerHTML =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>';
  syncFold(b, n);
  b.addEventListener('pointerdown', (e) => {
    // 防止标题栏拖拽或指针捕获吃掉折叠按钮的点击
    e.stopPropagation();
  });
  b.onclick = (e) => {
    e?.stopPropagation?.();
    setCollapsed(el, body, n, !n.collapsed, { manual: true });
  };
  return b;
}

// 拆出按钮：主板上的按钮把这张卡变成独立小窗，小窗里由 CSS 隐藏（已经拆出去了）
function makePop(n, onDetach) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pop';
  b.title = '拆成独立小窗';
  b.setAttribute('aria-label', '把这张卡片拆成独立小窗');
  b.innerHTML =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="12" height="12" rx="2.5"/><path d="M8 5.5h10a2.5 2.5 0 0 1 2.5 2.5v10"/><path d="M13 14h-8M11 17.5H5"/></svg>';
  b.onclick = () => onDetach(n);
  return b;
}

// ---------- 建卡 ----------
// onDelete(el, n) / onDetach(n) 由编排层（board.js）注入：这两个动作会改变可见卡集合，
// 需要触发 render，放在 card.js 里会造成 card→board 循环依赖
export function makeCard(n, idx, isDetach, onDelete, onDetach) {
  const el = document.createElement('div');
  el.className = 'note' + (n.kind === 'todo' ? ' todo' : '') + (n.done ? ' done' : '')
    + (n.collapsed && !isDetach ? ' collapsed' : '')
    + (n.id === justAddedId || staggerAll ? ' pop-in' : '');
  el.style.setProperty('--i', idx); // stagger：逐张延迟入场
  el.dataset.id = n.id;             // 拖拽排序时按 DOM 顺序回写 notes 数组

  // 颜色层：只建元素，底色由 paintNoteColors 统一落
  const tint = document.createElement('div');
  tint.className = 'tint';
  el.appendChild(tint);

  const head = document.createElement('div');
  head.className = 'head';
  registerDraggable(head, el, n, isDetach);
  if (n.kind === 'todo') head.appendChild(makeChk(el, n));
  head.appendChild(makeDots(el, n));
  const body = document.createElement('div');
  body.className = 'body';
  body.contentEditable = n.collapsed && !isDetach ? 'false' : 'plaintext-only';
  body.textContent = n.text;
  body.addEventListener('click', () => {
    if (!n.collapsed || isDetach) return;
    setCollapsed(el, body, n, false, { manual: true });
    body.focus();
  });

  // 标题栏右侧操作区：收起/展开 + 拆出小窗 + 删除。贴右由这个 wrapper 负责，
  // 小窗里 .fold / .pop 隐藏后删除键仍然贴右，不用为它再补一条 margin-left:auto
  const tools = document.createElement('div');
  tools.className = 'tools';
  if (!isDetach) {
    tools.appendChild(makeFold(el, n, body));
    tools.appendChild(makePop(n, onDetach));
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'del'; del.title = '删除'; del.setAttribute('aria-label', '删除这张卡片');
  del.innerHTML =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
  del.onclick = () => onDelete(el, n);
  tools.appendChild(del);
  head.appendChild(tools);

  body.oninput = () => {
    // 清空后残留的 <br> 会让 :empty 占位符失效，手动清掉
    if (body.textContent === '' && body.innerHTML !== '') body.innerHTML = '';
    n.text = body.textContent;
    scheduleLayout(); // 打字可能换行改高度：这张卡变高，排在它后面的都要下移（rAF 节流）
    saveSoon();
  };
  // 失焦即落盘：接收端只保得住"当前正聚焦那张卡"的文本，打完字立刻点到别的窗口
  // 继续写，防抖里那 300ms 就会被对方的旧快照回退掉（勾和色已经走 saveNow，文字补这一刀）
  // 如果内容较长且用户没有手动展开过，写完失焦时自动收起为第一行摘要
  body.onblur = (e) => {
    // 同步一次最新文本，避免粘贴后直接失焦时 n.text 仍是旧值
    if (body.textContent === '' && body.innerHTML !== '') body.innerHTML = '';
    n.text = body.textContent;
    // 点卡片自己的按钮（折叠/色点/勾选/拆出/删除）时先不自动收起，
    // 否则 blur 先把卡片折叠、紧接着 fold 的 onclick 又把它弹回展开
    if (e && e.relatedTarget && typeof el.contains === 'function' && el.contains(e.relatedTarget)) {
      saveNow();
      return;
    }
    const text = body.innerText || body.textContent || '';
    if (!isDetach && !n.collapsed && !manuallyExpanded.has(n.id) &&
        (isLongText(text) || isVisuallyTall(body))) {
      setCollapsed(el, body, n, true);
      return;
    }
    saveNow();
  };

  el.appendChild(head);
  el.appendChild(body);
  paintNoteColors(el, n); // 初次上色：卡片底、色点、选中环、勾选框浓色都在这一个函数里
  return el;
}
