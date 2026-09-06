// 回收站面板：软删除的便签暂存在这里，可恢复或永久删除。
// 数量只在打开的面板标题里显示，dock 图标上不挂徽章。
// 数据操作在 store.js（moveToTrash / restoreFromTrash / purgeFromTrash / clearTrash），
// 这里只负责 UI 渲染和事件绑定
import { state, restoreFromTrash, purgeFromTrash, clearTrash, purgeExpiredTrash } from './store.js';
import { notify } from './ui.js';

const panel = document.getElementById('trashPanel');
const listEl = document.getElementById('trashList');
const countEl = document.getElementById('trashCount');
const trashBtn = document.getElementById('trashBtn');

// 小窗没有回收站按钮和面板（只有一张卡，删了就收窗）
const isDetach = !!state.cardId;

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const diff = now - d;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前';
  return d.toLocaleDateString('zh-CN');
}

function renderTrashList() {
  purgeExpiredTrash(); // 打开时清理超过 30 天的
  const items = state.trash;
  countEl.textContent = items.length + ' 张';
  if (!items.length) {
    listEl.innerHTML = '<div class="trash-empty">回收站是空的</div>';
    return;
  }
  listEl.innerHTML = '';
  items.forEach((n) => {
    const row = document.createElement('div');
    row.className = 'trash-item';
    row.dataset.id = n.id;

    const preview = document.createElement('div');
    preview.className = 'preview';
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = n.text || '(空便签)';
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = (n.kind === 'todo' ? '待办' : '便签') + ' · ' + formatTime(n.deletedAt);
    preview.appendChild(text);
    preview.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'actions';
    const restoreBtn = document.createElement('button');
    restoreBtn.className = 'restore';
    restoreBtn.textContent = '恢复';
    restoreBtn.title = '恢复这张便签';
    restoreBtn.onclick = () => {
      restoreFromTrash(n.id);
      renderTrashList();
      notify('已恢复');
    };
    const purgeBtn = document.createElement('button');
    purgeBtn.className = 'purge';
    purgeBtn.textContent = '删除';
    purgeBtn.title = '永久删除（不可恢复）';
    purgeBtn.onclick = () => {
      purgeFromTrash(n.id);
      renderTrashList();
    };
    actions.appendChild(restoreBtn);
    actions.appendChild(purgeBtn);

    row.appendChild(preview);
    row.appendChild(actions);
    listEl.appendChild(row);
  });
}

export function openTrash() {
  if (isDetach) return;
  renderTrashList();
  panel.hidden = false;
}
export function closeTrash() { panel.hidden = true; }

// 外部数据变化时：面板开着就就地重渲染（关着就等下次打开再刷），
// 避免另一窗口删/恢复便签时这里还停在旧列表
export function refreshTrashPanel() {
  if (isDetach || panel.hidden) return;
  renderTrashList();
}
// 外部数据变化时无需更新徽章（已移除），保留空函数避免 main.js 引用报错
export function refreshTrashBadge() {}

if (!isDetach && trashBtn) {
  trashBtn.onclick = () => {
    if (panel.hidden) openTrash();
    else closeTrash();
  };
  document.getElementById('trashClose').onclick = closeTrash;
  // 点击面板外部关闭
  panel.addEventListener('click', (e) => { if (e.target === panel) closeTrash(); });
  // 清空回收站
  document.getElementById('trashClearAll').onclick = () => {
    if (!state.trash.length) return;
    clearTrash();
    renderTrashList();
    notify('回收站已清空');
  };
  // Esc 关闭
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); closeTrash(); }
  });
}
