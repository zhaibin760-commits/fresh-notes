// 提示条：撤销入口和"保存失败"这类反馈共用一条。UI 层里唯一被别处直接调的模块
const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toastMsg');
const undoBtn = document.getElementById('undoBtn');
let toastTimer = null;
let undoFn = null; // 有待撤销操作时才有值，撤销完成或放弃后置空

// 只要还有可撤销的删除就留着撤销入口：删除后紧跟的保存失败提示会替换掉文案，
// 若只看 withUndo，那次撤销机会就没了
function show(msg, withUndo, ms) {
  toastMsg.textContent = msg;
  undoBtn.hidden = !(withUndo || undoFn);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
    undoFn = null; // 消失即放弃这次撤销：留着会被后续 notify 的撤销按钮误触发
  }, ms || 4000);
}

export function showToast(msg, withUndo, ms) { show(msg, withUndo, ms); }
// 失败提示直接占用提示条（静默丢数据比什么都严重），撤销按钮由 undoFn 兜住
export function notify(msg) { show(msg, false, 5000); }

// 谁提供撤销能力谁注册（board 删除卡片时挂上回滚闭包，撤销后自动清空）
export function setUndo(fn) { undoFn = fn; }

function runUndo() {
  const fn = undoFn;
  undoFn = null;
  clearTimeout(toastTimer);
  toast.classList.remove('show');
  if (fn) fn();
}

undoBtn.onclick = runUndo;

// Ctrl+Z 也能撤销：焦点在正文/输入框里时不抢——那是系统文本撤销的地盘，
// 删完卡焦点落在 body 上，正好能直接按 Ctrl+Z 捡回来
window.addEventListener('keydown', (e) => {
  if (!undoFn || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (e.key.toLowerCase() !== 'z') return;
  const ae = document.activeElement;
  if (ae && (ae.isContentEditable || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  e.preventDefault();
  runUndo();
});
