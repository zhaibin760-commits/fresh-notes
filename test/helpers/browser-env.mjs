// 浏览器环境 mock：r/store.js、r/card.js、r/dnd.js、r/reveal.js 在模块顶层就读
// document / window / localStorage，Node 里跑单测必须先把这些桩搭好。
// 用法：在测试文件第一行 `import './helpers/browser-env.mjs';`（ESM 按 import 顺序先求值，
// 保证桩在被测模块 import 之前就位）。

// 一个够用的假 DOM 元素：样式表、dataset、classList、子节点、事件、矩形都在
export function makeEl(tag = 'div') {
  const el = {
    tagName: tag.toUpperCase(),
    style: {
      _props: {},
      setProperty(k, v) { this._props[k] = String(v); },
      removeProperty(k) { delete this._props[k]; },
    },
    dataset: {},
    _classes: new Set(),
    classList: {
      add(c) { el._classes.add(c); },
      remove(c) { el._classes.delete(c); },
      toggle(c, on) {
        if (on === undefined) on = !el._classes.has(c);
        on ? el._classes.add(c) : el._classes.delete(c);
      },
      contains(c) { return el._classes.has(c); },
    },
    _children: [],
    _attrs: {},
    appendChild(child) { el._children.push(child); child.parentNode = el; return child; },
    insertBefore(child, ref) {
      const i = ref ? el._children.indexOf(ref) : el._children.length;
      if (i < 0) el._children.push(child); else el._children.splice(i, 0, child);
      child.parentNode = el; return child;
    },
    replaceWith(other) {
      const p = el.parentNode;
      if (!p) return;
      const i = p._children.indexOf(el);
      if (i >= 0) p._children.splice(i, 1, other);
    },
    setAttribute(k, v) { el._attrs[k] = String(v); },
    getAttribute(k) { return k in el._attrs ? el._attrs[k] : null; },
    removeAttribute(k) { delete el._attrs[k]; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
    },
    focus() {},
  };
  return el;
}

const lsStore = {};
globalThis.localStorage = {
  getItem: (k) => (k in lsStore ? lsStore[k] : null),
  setItem: (k, v) => { lsStore[k] = String(v); },
  removeItem: (k) => { delete lsStore[k]; },
  _clear() { for (const k of Object.keys(lsStore)) delete lsStore[k]; },
  _dump() { return { ...lsStore }; },
};

globalThis.location = { search: '' };

const winListeners = {};
globalThis.window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); },
  removeEventListener() {},
  // IPC 桩：测试可覆写 window.api.xxx 模拟主进程回包
  api: {
    saveNotes: async () => true,
    loadNotes: async () => [],
    saveSettings: async () => true,
    loadSettings: async () => null,
    setAppearance() {},
    flushNotes: () => true,
    onNotesSync() {}, onThemeSync() {}, onCardReturned() {},
  },
  _winListeners: winListeners,
};

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

// 共享 board：card.js / dnd.js / reveal.js 在模块加载时就 getElementById('board')
// 捕获了这个常量，测试要操作它的子节点就得拿到同一个对象
const boardEl = makeEl();
const dockEl = makeEl();
globalThis.document = {
  documentElement: makeEl('html'),
  activeElement: null,
  getElementById: (id) => (id === 'board' ? boardEl : id === 'dock' ? dockEl : makeEl()),
  createElement: () => makeEl(),
  addEventListener() {},
};

export { lsStore, boardEl, dockEl };
