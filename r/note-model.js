// 纯数据模型层：note / theme 的校验与合并。不依赖 DOM、不依赖 Electron，
// 可以直接在 node --test 里单测。store.js 负责 IPC 和状态管理，这里只做数据整形
import { ACCENTS } from './palette.js';

// 单条便签的字段 schema 版本。
// 文件壳版本（裸数组 v0 / {v,notes} v1）由主进程 main.js 管；这里管"一条 note 上有
// 哪些字段"。每次加字段（pinned / createdAt…）时把版本号 +1，并在 migrateNote 里补
// 一条迁移——老用户的数据启动时自动升级，不用靠散落各处的 `x.xxx || 默认值` 猜
export const NOTE_SCHEMA_VERSION = 1;

// 单条 note 的版本迁移：输入磁盘上的旧对象，就地补齐结构到当前 schema。
// 迁移只负责"结构升级"（补字段 / 改字段名 / 转类型），非法值回退仍由 normalizeNotes 负责。
// 新增字段示例（v1→v2 加置顶）：
//   if (NOTE_SCHEMA_VERSION >= 2 && !('pinned' in x)) x.pinned = false;
export function migrateNote(x) {
  // v1 是初始字段集（id/text/color/kind/done + 可选 detached/bounds），暂无历史包袱
  return x;
}

// settings.json 用户可以手工编辑，也可能带着旧版本的脏字段：只取认识的五个键并
// 逐个校验，非法值回默认（custom 尤其要限成颜色字面量，否则会原样进 CSS）。
// 不认识的键一律丢弃，否则会被一起写回文件、和将来新增的同名字段撞车
export function normalizeTheme(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: t.mode === 'mono' ? 'mono' : 'multi',
    color: Number.isInteger(t.color) && t.color >= 0 && t.color < ACCENTS.length ? t.color : 0,
    custom: typeof t.custom === 'string' && /^#[0-9a-f]{3,8}$/i.test(t.custom) ? t.custom : null,
    appearance: t.appearance === 'light' || t.appearance === 'dark' ? t.appearance : 'auto',
    density: t.density === 'compact' || t.density === 'roomy' ? t.density : 'standard',
  };
}

// notes.json 用户可以手工编辑，条目级也要过一遍才能用：id 是拖拽排序和撤销的锚点，
// 缺失或重复会让 reorderFromDom 整体失效；kind/done 只认合法值；text 一律转字符串。
// 除了非对象条目，其余一律救回来而不是丢弃——用户写的字不能无声消失
export function normalizeNotes(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  raw.forEach((x, i) => {
    if (!x || typeof x !== 'object') return;
    migrateNote(x); // 先把旧版本结构升到当前 schema，再做非法值校验
    let id = typeof x.id === 'string' && x.id ? x.id : 'legacy-' + i;
    while (seen.has(id)) id += '~';
    seen.add(id);
    const n = {
      id,
      text: typeof x.text === 'string' ? x.text : '',
      color: Number.isInteger(x.color) && x.color >= 0 ? x.color : 0,
      kind: x.kind === 'todo' ? 'todo' : 'note',
      done: !!x.done,
    };
    if (x.detached) n.detached = true;
    if (x.collapsed) n.collapsed = true;
    // deletedAt 只在回收站项目上有：正常便签不带这个字段，normalize 时不主动加
    if (Number.isFinite(x.deletedAt)) n.deletedAt = x.deletedAt;
    const b = x.bounds;
    if (b && typeof b === 'object' && [b.x, b.y, b.width, b.height].every(Number.isFinite)) {
      n.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    }
    out.push(n);
  });
  return out;
}

// 多窗口同步合并：只就地写回字段，不换对象身份——卡片上的事件闭包捕获的就是
// 渲染时那个对象，整条换成新对象会让闭包改到孤儿上。消失的标记（detached / bounds）显式删掉
export function mergeInto(keep, n, keepText) {
  if (!keepText) keep.text = n.text;
  keep.color = n.color;
  keep.kind = n.kind;
  keep.done = n.done;
  if (n.detached) keep.detached = true; else delete keep.detached;
  if (n.collapsed) keep.collapsed = true; else delete keep.collapsed;
  if (n.bounds) keep.bounds = n.bounds; else delete keep.bounds;
  return keep;
}

// 导入校验：从外部 JSON 文本里提取可合并的便签数组，逐条过 normalizeNotes。
// 返回 {notes, imported, skipped, errors}——imported 是通过校验的条数，
// skipped 是被丢弃的条数（非对象/缺 id 等），errors 是前几条错误的描述，
// 让界面能告诉用户"导入了 X 条，跳过 Y 条"而不是笼统的"导入成功/失败"
export function parseImportText(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { return { notes: [], trash: [], imported: 0, skipped: 0, errors: ['JSON 解析失败：' + e.message] }; }
  // 兼容两种形状：裸数组（旧导出/其他软件）、{v, notes}（本软件导出）
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.notes) ? raw.notes : null);
  if (!arr) return { notes: [], trash: [], imported: 0, skipped: 0, errors: ['未找到便签数据：文件既不是数组也不是 {notes:[...]} 格式'] };
  const normalized = normalizeNotes(arr);
  const rawTrash = raw && !Array.isArray(raw) && Array.isArray(raw.trash) ? raw.trash : [];
  const noteIds = new Set(normalized.map((n) => n.id));
  const normalizedTrash = normalizeNotes(rawTrash).filter((n) => !noteIds.has(n.id));
  const skipped = arr.length - normalized.length + rawTrash.length - normalizedTrash.length;
  const errors = [];
  // 收集前 5 条被跳过的原因，给用户一个具体的提示而不是"跳过了 N 条"
  if (skipped > 0) {
    arr.forEach((x, i) => {
      if (errors.length >= 5) return;
      if (!x || typeof x !== 'object') errors.push(`第 ${i + 1} 条：不是对象`);
    });
    if (errors.length < skipped && errors.length < 5) errors.push(`其余 ${skipped - errors.length} 条因格式问题被跳过`);
  }
  return {
    notes: normalized,
    trash: normalizedTrash,
    imported: normalized.length + normalizedTrash.length,
    skipped,
    errors,
  };
}
