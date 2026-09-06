// 设置面板：外观档位 + 显示密度 + 便签配色模式 + 主题色（预设与自定义拾色）。
// 只有主板有入口（小窗里 setBtn 由 CSS 隐藏），改完由 store 广播给其它窗口
import { ACCENTS } from './palette.js';
import { state, persistTheme, applyTheme, saveNow } from './store.js';
import { restyleNotes, syncDom } from './board.js';
import { notify } from './ui.js';
import { parseImportText } from './note-model.js';

const settingsEl = document.getElementById('settings');
const setBtn = document.getElementById('setBtn');
const presetHost = document.getElementById('presetHost');
const modeMulti = document.getElementById('modeMulti');
const modeMono = document.getElementById('modeMono');
const appearSeg = document.getElementById('appearSeg');
const densitySeg = document.getElementById('densitySeg');
const customCell = document.getElementById('customCell');
const customFace = document.getElementById('customFace');
const mixer = document.getElementById('mixer');
const mixInputs = [...mixer.querySelectorAll('input')];
const pickColor = document.getElementById('pickColor');
const resetCustom = document.getElementById('resetCustom');

function theme() { return state.theme; }

// 预设色块只建一次。放在 renderSettings 里重建 innerHTML 的话，被点的这个按钮会在
// click 还在冒泡的时候就被摘出文档，等事件到 document 时 settingsEl.contains(target)
// 已经是 false —— 表现就是"点一下预设色，整个设置面板自己关掉了"
presetHost.innerHTML = ACCENTS.map((c, i) =>
  `<button class="sw" style="background:${c};--sw-c:${c}" data-i="${i}" title="主题色 ${i + 1}" aria-label="主题色 ${i + 1}"></button>`
).join('');

export function renderSettings() {
  const t = theme();
  modeMulti.classList.toggle('on', t.mode === 'multi');
  modeMono.classList.toggle('on', t.mode === 'mono');
  appearSeg.querySelectorAll('button').forEach((b) =>
    b.classList.toggle('on', b.dataset.a === t.appearance));
  densitySeg.querySelectorAll('button').forEach((b) =>
    b.classList.toggle('on', b.dataset.d === t.density));
  presetHost.querySelectorAll('.sw').forEach((b, i) => {
    const on = !t.custom && i === t.color;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  // 自定义色块：用了自定义色就显示该色并高亮，否则保持彩虹环
  const custom = !!t.custom;
  customCell.classList.toggle('on', custom);
  customCell.style.setProperty('--sw-c', custom ? t.custom : 'var(--accent)');
  customFace.style.background = custom ? t.custom : '';
  mixerSync(custom ? t.custom : (ACCENTS[t.color] || ACCENTS[0]));
  resetCustom.classList.toggle('on', custom);
}

function setTheme(patch) {
  Object.assign(state.theme, patch);
  persistTheme();
  applyTheme();
  renderSettings();
  // 只就地换颜色和显隐；走全量 render() 会把正在输入的那张卡片连光标一起弄丢
  restyleNotes();
}
modeMulti.onclick = () => { if (theme().mode !== 'multi') setTheme({ mode: 'multi' }); };
modeMono.onclick = () => { if (theme().mode !== 'mono') setTheme({ mode: 'mono' }); };
appearSeg.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || b.dataset.a === theme().appearance) return;
  setTheme({ appearance: b.dataset.a });
};
densitySeg.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || b.dataset.d === theme().density) return;
  setTheme({ density: b.dataset.d });
};
presetHost.onclick = (e) => {
  const b = e.target.closest('.sw');
  if (!b) return;
  const i = +b.dataset.i;
  if (!theme().custom && i === theme().color) return;
  setTheme({ mode: 'mono', color: i, custom: null });
};
// 从屏幕取色：主进程抓屏 → 全屏取色层 → 回传十六进制。入口只有色板末尾
// 挨着彩虹环的那格吸管。取色窗挡住整屏，期间应用窗口藏起来，按钮置灰只是防重复点击
async function pickFromScreen(btn) {
  btn.disabled = true;
  let res = null;
  try { res = await window.api.pickColor(); } catch { /* 下面按取色失败处理 */ }
  btn.disabled = false;
  if (!res || res.ok !== true) { notify('取色失败：' + ((res && res.error) || '取色窗口未能打开')); return; }
  if (res.hex) setTheme({ mode: 'mono', custom: res.hex }); // hex 为 null = 用户自己取消，保持原样
}
pickColor.onclick = () => pickFromScreen(pickColor);
// 自选颜色：色板末尾的彩虹环点开自制 RGB 调色条。原先这里盖着 input[type=color]，
// 弹出的是系统取色对话框——它自带的那根吸管是 OS 控件，出不了自家窗口也删不掉，
// 换成自制滑杆后全应用只剩色板末尾那一根能用的吸管。
// 拖动只做即时预览（便签底色走 color-mix 自动跟随令牌），松手才提交，
// 避免一边拖一边重建 DOM 和写盘
function mixerHex() {
  return '#' + mixInputs.map((i) => (+i.value).toString(16).padStart(2, '0')).join('');
}
function mixerSync(hex) {
  const n = parseInt(hex.slice(1), 16);
  mixInputs.forEach((i, k) => {
    i.value = (n >> (16 - k * 8)) & 255;
    i.nextElementSibling.textContent = i.value;
  });
}
customCell.onclick = () => {
  mixer.hidden = !mixer.hidden;
  customCell.setAttribute('aria-expanded', String(!mixer.hidden));
};
mixer.addEventListener('input', (e) => {
  const i = e.target.closest('input');
  if (!i) return;
  i.nextElementSibling.textContent = i.value;
  const hex = mixerHex();
  document.documentElement.style.setProperty('--accent', hex);
  customCell.style.setProperty('--sw-c', hex);
  customFace.style.background = hex;
  customCell.classList.add('on');
});
mixer.addEventListener('change', () => setTheme({ mode: 'mono', custom: mixerHex() }));
resetCustom.onclick = () => { if (theme().custom) setTheme({ custom: null }); };

function showSettings(yes) {
  if (settingsEl.classList.contains('show') === yes) return;
  settingsEl.classList.toggle('show', yes);
  setBtn.setAttribute('aria-expanded', String(yes));
  if (yes) { renderSettings(); return; }
  // 焦点还在面板里就关掉，键盘用户会走进看不见的区域，把焦点还给触发它的按钮
  if (settingsEl.contains(document.activeElement)) setBtn.focus();
}
setBtn.onclick = (e) => {
  e.stopPropagation();
  showSettings(!settingsEl.classList.contains('show'));
};
document.addEventListener('click', (e) => {
  if (!settingsEl.classList.contains('show')) return;
  if (settingsEl.contains(e.target) || setBtn.contains(e.target)) return;
  showSettings(false);
});
// Esc 收面板（Ctrl+N / Ctrl+T 那类全局快捷键在 chrome.js）
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !settingsEl.classList.contains('show')) return;
  e.preventDefault();
  showSettings(false);
});

// ---------- 数据管理：导出 / 导入 ----------
const exportBtn = document.getElementById('exportBtn');
const importBtn = document.getElementById('importBtn');

// 导出：把当前便签序列化为带版本壳的 JSON，交给主进程写文件
exportBtn.onclick = async () => {
  exportBtn.disabled = true;
  try {
    const text = JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), notes: state.notes, trash: state.trash }, null, 2);
    const res = await window.api.exportNotes(text);
    if (res && res.ok) notify('已导出到 ' + res.filePath);
    else if (!res || !res.canceled) notify('导出失败：' + ((res && res.error) || '未知错误'));
  } catch (err) {
    notify('导出失败：' + (err && err.message || err));
  } finally {
    exportBtn.disabled = false;
  }
};

// 导入：选文件 → parseImportText 校验 → 按 id 去重合并 → 保存 → 报告结果
// 不覆盖现有便签（同 id 的跳过），避免导入旧备份把新内容冲掉
importBtn.onclick = async () => {
  importBtn.disabled = true;
  try {
    const res = await window.api.importNotes();
    if (!res || res.canceled) return;
    if (!res.ok) { notify('导入失败：' + (res.error || '无法读取文件')); return; }
    const parsed = parseImportText(res.text);
    if (!parsed.imported) {
      notify('导入失败：' + (parsed.errors[0] || '文件中没有可用的便签'));
      return;
    }
    const have = new Set([...state.notes, ...state.trash].map((n) => n.id));
    const fresh = parsed.notes.filter((n) => !have.has(n.id));
    fresh.forEach((n) => have.add(n.id));
    const freshTrash = parsed.trash.filter((n) => !have.has(n.id));
    const duplicates = parsed.imported - fresh.length - freshTrash.length;
    if (fresh.length || freshTrash.length) {
      state.notes = [...fresh, ...state.notes]; // 导入的放最前面，用户一眼能看到
      state.trash = [...freshTrash, ...state.trash];
      saveNow();
      syncDom();
    }
    let msg = `导入完成：新增 ${fresh.length} 张`;
    if (freshTrash.length) msg += `，回收站 ${freshTrash.length} 张`;
    if (duplicates) msg += `，跳过重复 ${duplicates} 张`;
    if (parsed.skipped) msg += `，格式错误跳过 ${parsed.skipped} 张`;
    notify(msg);
  } catch (err) {
    notify('导入失败：' + (err && err.message || err));
  } finally {
    importBtn.disabled = false;
  }
};
