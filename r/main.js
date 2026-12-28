// 入口：先把异常转发接上，再挂订阅、上色、读数据，最后按磁盘上的 detached 标记重建小窗
import { state, listeners, applyTheme, loadSettingsIntoState, loadNotesIntoState,
  applyRemoteNotes, applyRemoteTheme, onCardReturned, saveNow } from './store.js';
import { mount, syncDom, restyleNotes } from './board.js';
import { renderSettings } from './settings.js';
import { notify } from './ui.js';
import { refreshTrashBadge, refreshTrashPanel } from './trash.js';
import { normalizeNotes } from './note-model.js';
import { initDockLiquidGlass } from './liquid-glass.js';
import './chrome.js';

// 渲染端异常主进程收不到（不走同一套 uncaughtException），不转发出去的话
// 界面白屏时 crash.log 里一个字都没有。同时弹出错误覆盖层，不白屏，
// 并把当前内存里的便签备份到 localStorage——刷新后能从紧急备份里捞回来
const errorOverlay = document.getElementById('errorOverlay');
const errorMsg = document.getElementById('errorMsg');
function showErrorOverlay(msg) {
  if (!errorOverlay) return;
  errorMsg.textContent = msg;
  errorOverlay.hidden = false;
  // 紧急备份：把当前内存里的便签存进 localStorage，刷新后可恢复
  // state 可能还没初始化（模块加载阶段就崩了），防御性检查
  try {
    if (typeof state !== 'undefined' && state.notes) {
      localStorage.setItem('emergency-backup', JSON.stringify({
        time: Date.now(), notes: state.notes, trash: state.trash,
      }));
    }
  } catch { /* localStorage 满了或不可用，不拦错误展示 */ }
}
document.getElementById('errorRefresh').onclick = () => location.reload();
document.getElementById('errorClose').onclick = () => { errorOverlay.hidden = true; };

window.addEventListener('error', (e) => {
  const msg = `${e.message} at ${(e.filename || '').split(/[\\/]/).pop()}:${e.lineno}:${e.colno}`;
  window.api?.reportError?.(msg);
  showErrorOverlay(msg);
});
window.addEventListener('unhandledrejection', (e) => {
  const msg = 'unhandledrejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason);
  window.api?.reportError?.(msg);
  showErrorOverlay(msg);
});

listeners.notify = notify;
listeners.themeRecolored = () => {
  restyleNotes();
  if (!state.cardId) renderSettings(); // 小窗没有设置面板，别白算一遍
};
listeners.notesChanged = () => { syncDom(); refreshTrashBadge(); refreshTrashPanel(); };

// 首帧就按（缓存的）主题上色，避免闪一下默认主题
applyTheme();

window.api.onNotesSync((data, revision) => applyRemoteNotes(data, revision));
window.api.onThemeSync(applyRemoteTheme);
window.api.onCardReturned((id, bounds) => onCardReturned(id, bounds));

// 设置和便签是两条独立的 IPC，先后不固定。等两边都到位再上板，
// 免得卡片先按旧主题画一遍、紧接着又被重画
Promise.all([loadSettingsIntoState(), loadNotesIntoState()]).then(() => {
  mount();
  initDockLiquidGlass();
  restoreDetached();
  recoverFromEmergencyBackup();
  refreshTrashBadge(); // 数据加载完后刷新回收站徽章（模块加载时数据还没到）
});

// 异常退出恢复：上次崩溃时 showErrorOverlay 把便签备份进了 localStorage。
// 启动时如果有备份，把备份里有但当前没有的便签按 id 合并回来，然后清掉备份。
// 只在主板做（小窗恢复会重复），且只恢复"当前数据里不存在的 id"，避免覆盖正常数据
function recoverFromEmergencyBackup() {
  if (state.cardId) return; // 小窗不做恢复
  let raw;
  try { raw = localStorage.getItem('emergency-backup'); } catch { return; }
  if (!raw) return;
  try {
    const backup = JSON.parse(raw);
    if (!backup || !Array.isArray(backup.notes)) { localStorage.removeItem('emergency-backup'); return; }
    // 两个集合共用一套 id：不能只在各自集合里去重，否则删除/恢复刚好
    // 卡在崩溃前后时，同一张卡会被恢复到主板和回收站各一份。
    const known = new Set([...state.notes, ...state.trash].map((n) => n.id));
    const recovered = normalizeNotes(backup.notes).filter((n) => !known.has(n.id));
    recovered.forEach((n) => known.add(n.id));
    // 回收站也一并捞回：按 id 去重，当前已有的不重复加入
    if (Array.isArray(backup.trash) && backup.trash.length) {
      const recoveredTrash = normalizeNotes(backup.trash).filter((n) => !known.has(n.id));
      recoveredTrash.forEach((n) => known.add(n.id));
      if (recoveredTrash.length) state.trash = [...recoveredTrash, ...state.trash];
    }
    if (recovered.length) {
      state.notes = [...recovered, ...state.notes];
      saveNow();
      notify(`检测到上次异常退出，已恢复 ${recovered.length} 张便签`);
      syncDom();
    } else if (Array.isArray(backup.trash) && backup.trash.length) {
      saveNow(); // 只恢复了回收站也要落盘
    }
  } catch { /* 备份损坏，清掉就行 */ }
  try { localStorage.removeItem('emergency-backup'); } catch { /* 清不掉也不拦启动 */ }
}

// 上次退出时还拆在外面的卡：重开机后按磁盘上的标记把小窗建回来
function restoreDetached() {
  if (state.cardId) return; // 小窗自己不负责重建兄弟窗口
  for (const n of state.notes) {
    if (!n.detached) continue;
    const id = n.id;
    // rejected 也要当作"没建起来"：主进程那边抛异常的话，标记会一直留在盘上，
    // 这张卡既不在板上也没有小窗显示它
    const failed = () => onCardReturned(id, null); // 建不回来就当作已回流
    window.api.detachCard(id).then((ok) => { if (!ok) failed(); }, failed);
  }
}
