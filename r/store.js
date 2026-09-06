// 数据与状态层：theme + notes 两份持久化状态，保存（防抖 + 退出兜底），
// 多窗口同步的接收端。UI 一律通过回调订阅，这里不认识卡片和面板
import { ACCENTS, hexToRgb, rgbHex, inkOn, monoTint, chkFill } from './palette.js';
import { normalizeTheme, normalizeNotes, mergeInto } from './note-model.js';

// normalizeTheme / normalizeNotes 已移至 note-model.js（纯函数层，不依赖 DOM，可单测）

// 小窗模式：同一份 index.html 带 ?card=id 打开，只渲染这张卡。
// data-win 必须在模块求值时就落到 documentElement —— 脚本是 defer 的，
// 再晚一帧就会先闪出 dock 和设置键再收起
const cardParam = new URLSearchParams(location.search).get('card');
if (cardParam) document.documentElement.dataset.win = 'detach';

// 主题首帧缓存：settings.json 要异步读，先拿上次的缓存上色，避免闪一下默认主题
function readThemeCache() {
  try { return JSON.parse(localStorage.getItem('theme') || 'null'); } catch { return null; }
}
function cacheTheme() {
  try { localStorage.setItem('theme', JSON.stringify(state.theme)); } catch { /* 写不进还有 settings.json */ }
}

export const state = {
  theme: normalizeTheme(readThemeCache()),
  notes: [],
  trash: [],          // 回收站：软删除的便签，30 天后自动清理
  revision: 0,         // 主进程权威快照的版本号，用于合并多窗口的并发保存
  seq: 0,             // 配合时间戳生成唯一 id，避免同毫秒新建撞号
  cardId: cardParam || null,
};

// ---------- 订阅点：main.js 在启动时把 UI 侧的响应函数挂上来 ----------
const noop = () => {};
let onNotify = noop;        // (msg) 保存失败等提示
let onThemeRecolored = noop; // 系统深浅档变化（auto 模式）需要就地重刷卡片颜色
let onNotesChanged = noop;   // 收到其它窗口的同步，需要更新界面
const listeners = {
  set notify(fn) { onNotify = fn; },
  set themeRecolored(fn) { onThemeRecolored = fn; },
  set notesChanged(fn) { onNotesChanged = fn; },
};
export { listeners };

// ---------- 主题 ----------
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
export function resolvedAppearance() {
  if (state.theme.appearance === 'light' || state.theme.appearance === 'dark') return state.theme.appearance;
  return darkMedia.matches ? 'dark' : 'light';
}
// 主题色：单色档选的那一支（预设或拾色器）。多彩档下它只是设置里的一个值，不铺到界面上
function themeAccent() { const t = state.theme; return t.custom || ACCENTS[t.color] || ACCENTS[0]; }
// 全局强调色 --accent（dock 染色与外发光、置顶状态点、深色档选中段）：多彩档回落到色板首色。
// 以前这里直接发主题色，于是"选了单色再切回多彩"时 dock 还挂着上一次单色档选的颜色——
// 一个全局令牌被同时当成"单色档的配色"和"界面强调色"两种语义，早晚要撞
function chromeAccent() { return state.theme.mode === 'mono' ? themeAccent() : ACCENTS[0]; }
// 主题色的 RGB 形态：monoTint 和 chkFill 共用。兜底不是多余的——normalizeTheme 只在
// 装载时校验一次，手工改过的 settings.json 仍可能带进非法值
function accentRgb() { return hexToRgb(themeAccent()) || hexToRgb(ACCENTS[0]); }

export function applyTheme() {
  const root = document.documentElement;
  const dark = resolvedAppearance() === 'dark';
  const fill = chkFill(accentRgb(), dark);
  root.style.setProperty('--accent', chromeAccent());
  root.style.setProperty('--chk-fill', rgbHex(fill));
  root.style.setProperty('--chk-ink', inkOn(fill));
  root.style.setProperty('--mono-tint', monoTint(accentRgb(), dark)); // CSS 里的 color-mix 只是首帧兜底
  root.dataset.appearance = resolvedAppearance();
  root.dataset.mode = state.theme.mode; // 单色 / 多彩：决定便签底走主题色混底还是色板
  root.dataset.density = state.theme.density; // 只换尺寸令牌，卡片内规则全部读令牌
  // 主进程同步 nativeTheme，让 Chromium 的 prefers-color-scheme 与表单控件一起跟随
  window.api.setAppearance(state.theme.appearance);
}
// 跟随系统档：系统换深浅色时即时重算；手动档位不受系统影响
darkMedia.addEventListener('change', () => {
  if (state.theme.appearance !== 'auto') return;
  applyTheme();
  // 深色便签底/色点是 JS 侧独立色板，只换 CSS 令牌换不掉，但要就地换不能重建
  onThemeRecolored();
});

export function persistTheme() {
  cacheTheme();
  window.api.saveSettings(state.theme).then((ok) => { if (!ok) onNotify('主题设置保存失败'); });
}

export function loadSettingsIntoState() {
  return window.api.loadSettings().then((saved) => {
    if (!saved) { persistTheme(); return; }
    applyRemoteTheme(saved);
  });
}

// 收到别的窗口（主板改主题 → 小窗跟随）或磁盘里的设置。只认 normalizeTheme
// 认识的键，非法值回默认；改完就地重上色。
// 不再回写 settings.json：写盘是发起方那次的事，这里再 persist 就成环了
export function applyRemoteTheme(raw) {
  const fromFile = normalizeTheme(raw);
  if (JSON.stringify(fromFile) === JSON.stringify(state.theme)) return;
  state.theme = fromFile;
  cacheTheme();
  applyTheme();
  // 就地刷新：卡片也许还没加载（两个 IPC 谁先回来不固定），空板时这就是 no-op
  onThemeRecolored();
}

// ---------- 便签数据：保存（防抖 + 立即 + 退出兜底）与多窗口同步 ----------
// 写盘失败必须让用户看见：否则界面一直显示"已经存好了"，重启才发现内容没了
const SAVE_FAIL_MSG = '保存失败：磁盘空间不足或文件夹没有写权限';
// 数据量阈值：便签文本积累多了会拖慢加载和渲染。文件存储本身没有硬上限，
// 但超过 4MB 说明该清理了，超过 8MB 每次全量序列化和广播都会明显卡
const SIZE_WARN_MB = 4;
const SIZE_DANGER_MB = 8;
let sizeWarned = false; // 同一次会话只警告一次，免得每敲一键都弹

// 估算当前便签数据的 JSON 字节数。用 Blob 拿 UTF-8 字节数比 string.length 准（中文 3 字节）
export function dataSizeBytes() {
  try { return new Blob([JSON.stringify({ notes: state.notes, trash: state.trash })]).size; } catch { return 0; }
}

function checkDataSize() {
  const mb = dataSizeBytes() / (1024 * 1024);
  if (mb >= SIZE_DANGER_MB) {
    if (!sizeWarned) { sizeWarned = true; onNotify(`便签数据已达 ${mb.toFixed(1)}MB，建议导出备份后清理旧便签`); }
  } else if (mb >= SIZE_WARN_MB) {
    if (!sizeWarned) { sizeWarned = true; onNotify(`便签数据约 ${mb.toFixed(1)}MB，积累较多时建议定期清理`); }
  }
}
// dirty = 有改动还没确认落盘。置位在"产生改动"那一刻（不是开始写盘时），
// 否则防抖窗口期内遇到系统注销，pagehide 会以为没东西要写
let dirty = false;
let saveTick = 0; // 回包只核销自己那一次：期间又改过就继续留着脏标记

function savePayload() {
  return { notes: state.notes, trash: state.trash, revision: state.revision };
}

function settleSaveResult(result) {
  if (result && typeof result === 'object') {
    if (Number.isInteger(result.revision) && result.revision >= state.revision) state.revision = result.revision;
    // 并发合并后的权威结果不会广播回发起窗口，需在这里补上。
    if (result.ok && result.merged && result.data) applyRemoteNotes(result.data, result.revision);
    return result.ok === true;
  }
  // 兼容旧主进程及单元测试中的 boolean 桩。
  return result === true;
}

function save() {
  timer = null; // 进到这里意味着 timer 已触发或被 saveNow 清掉，清干净供 settle 判断
  const mine = ++saveTick;
  checkDataSize(); // 保存前检查数据量，超阈值警告一次
  const settle = (ok) => {
    if (!ok) { onNotify(SAVE_FAIL_MSG); return; } // 写失败保持 dirty，退出时还会再试
    // 还有待执行的防抖保存时不能清 dirty：那一次保存才是最新的，
    // 提前清掉会让 pagehide 以为无事可写，丢最后那次输入
    if (mine === saveTick && !timer) dirty = false;
  };
  window.api.saveNotes(savePayload()).then((result) => settle(settleSaveResult(result)), () => settle(false));
}

let timer = null;
export function saveSoon() { dirty = true; clearTimeout(timer); timer = setTimeout(save, 300); }
export function saveNow() { dirty = true; clearTimeout(timer); timer = null; save(); }

// 关窗按钮：先确认落盘成功再真关。返回是否已经存上，
// 最后一次落盘没成功就别关，否则用户以为存上了，实际丢了最后的输入
export function saveChecked() {
  dirty = true;
  clearTimeout(timer);
  timer = null;
  const mine = ++saveTick;
  return window.api.saveNotes(savePayload()).then(
    (result) => { const ok = settleSaveResult(result); if (ok) { if (mine === saveTick && !timer) dirty = false; return true; } onNotify(SAVE_FAIL_MSG); return false; },
    () => { onNotify(SAVE_FAIL_MSG); return false; } // IPC 通道本身异常同样算没存上
  );
}

// pagehide 兜底：覆盖任务栏关闭之外的退出路径（系统关机/注销/进程被正规回收）。
// sendSync 会卡住页面卸载，但这条路径本来就只剩落盘这一件事
window.addEventListener('pagehide', () => {
  if (!dirty) return;
  clearTimeout(timer);
  dirty = false;
  try {
    if (!window.api.flushNotes(savePayload())) onNotify(SAVE_FAIL_MSG);
  } catch { /* 主进程已记日志 */ }
});

// 自己的读盘快照只在"还没收到过别人的同步"时才算数：建窗那几毫秒里正好有别的窗口
// 落了盘的话，同步过来的那份比快照新，拿快照覆盖回去等于把刚写的内容回退掉
let gotSync = false;

export function loadNotesIntoState() {
  return window.api.loadNotes().then(
    (data) => {
      if (gotSync) return;
      state.notes = normalizeNotes(data && (data.notes || (Array.isArray(data) ? data : [])));
      state.trash = normalizeNotes(data && data.trash);
      if (Number.isInteger(data && data.revision)) state.revision = data.revision;
      purgeExpiredTrash(); // 启动时清理超过 30 天的回收站项目
    },
    () => {
      if (gotSync) return; // 已经有更新的数据在手上，读盘失败不算事
      onNotify('便签读取失败：数据文件可能不可用');
      state.notes = [];
      state.trash = [];
    }
  );
}

// 回收站保留期：30 天。超过的自动永久删除，启动时和打开回收站时各清一次
const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export function purgeExpiredTrash() {
  const now = Date.now();
  const before = state.trash.length;
  state.trash = state.trash.filter((n) => !n.deletedAt || (now - n.deletedAt) < TRASH_TTL_MS);
  if (state.trash.length !== before) saveSoon();
}

// mergeInto 已移至 note-model.js；applyRemoteNotes 里通过 import 调用
export function applyRemoteNotes(remote, revision) {
  gotSync = true; // 之后自己的读盘快照作废（见 loadNotesIntoState）
  const editingEl = document.activeElement;
  const editing = editingEl && editingEl.closest ? editingEl.closest('.note') : null;
  const editingId = editing ? editing.dataset.id : null;
  const remoteNotes = remote && Array.isArray(remote.notes) ? remote.notes : (Array.isArray(remote) ? remote : []);
  const remoteTrash = remote && Array.isArray(remote.trash) ? remote.trash : [];
  const local = new Map(state.notes.map((x) => [x.id, x]));
  state.notes = normalizeNotes(remoteNotes).map((n) => {
    const keep = local.get(n.id);
    if (!keep) return n;
    return mergeInto(keep, n, n.id === editingId);
  });
  state.trash = normalizeNotes(remoteTrash);
  if (Number.isInteger(revision) && revision >= state.revision) state.revision = revision;
  // 小窗里的卡被别处删除或移进回收站了：自动关窗，不留一个空白壳挂在桌面上
  if (state.cardId && !state.notes.some((n) => n.id === state.cardId)) {
    window.api.closeDetached(state.cardId);
  }
  // 这里故意不清 dirty：dirty 只在本窗口有"还没确认落盘的改动"时才为真，
  // 而这正是对方的快照说了不算的时候。清掉它，pagehide 会以为无事可写，
  // 上面刚保住的那点本地输入就没了。自己那次保存拿到回包后 settle() 会清
  onNotesChanged();
}

export function onCardReturned(id, bounds) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return; // 这张卡已经被删了：无事可做
  const wasOut = !!n.detached;
  if (wasOut) delete n.detached; // 约定"没有这个键 = 没拆出"，别留一个 false 在盘上
  // 几何要照收，不能因为标记没了就连坐标一起丢：card:returned 发给所有存活窗口，
  // 兄弟小窗可能抢先清掉标记并落盘，主板这时再 early return 就等于"回流但忘掉摆过的位置"
  if (bounds) n.bounds = bounds;
  if (!wasOut && !bounds) return; // 同步已经处理过这条，不必再写一遍盘
  onNotesChanged(); // 回流改变了可见卡集合，由 UI 侧决定怎么重排
  saveSoon();
}

// ---------- 回收站操作 ----------
// 软删除：从 notes 移到 trash，记 deletedAt。返回被移的那条（供撤销用）
export function moveToTrash(note) {
  const idx = state.notes.indexOf(note);
  if (idx < 0) return null;
  state.notes.splice(idx, 1);
  const trashed = { ...note, deletedAt: Date.now() };
  delete trashed.detached; // 进回收站的卡不应该还挂着 detached 标记
  state.trash.unshift(trashed);
  saveSoon();
  return trashed;
}

// 从回收站恢复：移回 notes，放到最前面让用户一眼看到
export function restoreFromTrash(id, detached = false) {
  const idx = state.trash.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  const [n] = state.trash.splice(idx, 1);
  delete n.deletedAt;
  if (detached) n.detached = true;
  state.notes.unshift(n); // 恢复的放最前面，用户一眼能看到
  saveSoon();
  return n;
}

// 永久删除：从回收站彻底删掉
export function purgeFromTrash(id) {
  const before = state.trash.length;
  state.trash = state.trash.filter((x) => x.id !== id);
  if (state.trash.length !== before) saveSoon();
  return state.trash.length !== before;
}

// 清空回收站
export function clearTrash() {
  if (!state.trash.length) return;
  state.trash = [];
  saveSoon();
}
