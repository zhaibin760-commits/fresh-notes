// 瀑布流布局：卡片绝对定位、逐行从左往右摆放（第一行排满再排第二行），
// 每张卡落进"当前最矮的那一列"——行序不变、列间高度自动均衡。
// 之前用 CSS columns：它是"先从上到下填满第一列再进第二列"，
// 视觉顺序和阅读习惯对不上，跨列拖拽的落点更是反直觉，所以换成手工布局。
// 卡片高度由正文决定，打字/换主题/换密度都可能变——这些时机都要重排。
const board = document.getElementById('board');

// 虚拟滚动：视口外的卡片 display:none，只保留位置数据。高度缓存避免
// display:none 后 offsetHeight=0 导致布局错乱。便签少于 40 张时不启用，
// 减少复杂度（少量卡片全量渲染更快）
const VIRTUAL_THRESHOLD = 40;
const VIEWPORT_BUFFER = 300; // 上下缓冲，避免快速滚动时看到空白
const heightCache = new Map(); // id → 高度

export function invalidateHeights() { heightCache.clear(); }

// 绝对定位的子元素不占父级滚动区域：用一个普通流里的空元素撑起内容高度，
// 滚动条和底部给 dock 让位的留白才正确。render() 的 innerHTML='' 会清掉它，
// 每次布局前确认它在
let spacer = null;
function ensureSpacer() {
  if (!spacer || spacer.parentNode !== board) {
    spacer = document.createElement('div');
    spacer.style.width = '0';
    board.appendChild(spacer);
  }
  return spacer;
}

// 参与布局的成员：卡片 + 拖拽占位框。跟手那张（dragging-fixed）悬在半空，
// 被搜索藏起来的（search-hidden）不占位——两者都跳过
function layoutItems() {
  return [...board.querySelectorAll('.note:not(.dragging-fixed), .note-placeholder')]
    .filter((el) => !el.classList.contains('search-hidden'));
}

export function layoutBoard() {
  const sp = ensureSpacer();
  const items = layoutItems();
  if (!items.length) { sp.style.height = '0px'; return; }

  const cs = getComputedStyle(board);
  const padL = parseFloat(cs.paddingLeft);
  const padT = parseFloat(cs.paddingTop);
  const padR = parseFloat(cs.paddingRight);
  // 绝对定位的坐标原点是 padding box 左上角：padding 要自己加回去
  const contentW = board.clientWidth - padL - padR;
  const gap = parseFloat(getComputedStyle(document.documentElement)
    .getPropertyValue('--note-gap')) || 10;
  // 列数阈值沿用原 fitColumns；小窗只有一张卡，固定单列拉满
  const w = board.clientWidth;
  const cols = document.documentElement.dataset.win === 'detach' ? 1
    : w < 380 ? 1 : w < 660 ? 2 : w < 960 ? 3 : 4;
  const colW = (contentW - (cols - 1) * gap) / cols;

  // 先统一写宽再统一量高：读写各成一批，避免每张卡都顶一次强制回流
  for (const el of items) el.style.width = colW + 'px';
  const heights = items.map((el) => {
    const h = el.offsetHeight;
    if (h > 0) heightCache.set(el.dataset.id, h); // 缓存高度，虚拟滚动隐藏后还能算出位置
    return h;
  });

  const colH = new Array(cols).fill(0);
  items.forEach((el, i) => {
    let c = 0;
    for (let k = 1; k < cols; k++) if (colH[k] < colH[c]) c = k;
    el.style.left = (padL + c * (colW + gap)) + 'px';
    el.style.top = (padT + colH[c]) + 'px';
    colH[c] += heights[i] + gap;
  });
  // 末张卡底下那道 gap 不算进内容高
  sp.style.height = Math.max(0, Math.max(...colH) - gap) + 'px';
  updateVisibility(); // 布局完后隐藏视口外的卡片
}

// 打字这类高频触发走这里：一帧最多排一次
let layoutRaf = 0;
export function scheduleLayout() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(() => { layoutRaf = 0; layoutBoard(); });
}

// 虚拟滚动：视口外的卡片加 .virtual-hidden（display:none），减少绘制成本。
// 拖拽中的卡片、占位框、搜索隐藏的卡片不参与判断（各自有自己的状态）。
// 便签数低于阈值时不启用——少量卡片全量绘制比切换 display 更快
function updateVisibility() {
  const items = layoutItems();
  if (items.length < VIRTUAL_THRESHOLD) {
    for (const el of items) el.classList.remove('virtual-hidden');
    return;
  }
  const scrollTop = board.scrollTop;
  const viewH = board.clientHeight;
  const top = scrollTop - VIEWPORT_BUFFER;
  const bottom = scrollTop + viewH + VIEWPORT_BUFFER;
  for (const el of items) {
    if (el.classList.contains('dragging-fixed')) continue; // 拖拽中的卡片悬在半空，不能藏
    const t = parseFloat(el.style.top) || 0;
    const h = el.offsetHeight || heightCache.get(el.dataset.id) || 200;
    if (t + h < top || t > bottom) {
      el.classList.add('virtual-hidden');
    } else {
      el.classList.remove('virtual-hidden');
    }
  }
}

// 滚动时更新可见性：rAF 节流，避免每次 scroll 事件都遍历所有卡片
let visRaf = 0;
export function scheduleVisibilityUpdate() {
  if (visRaf) return;
  visRaf = requestAnimationFrame(() => { visRaf = 0; updateVisibility(); });
}
