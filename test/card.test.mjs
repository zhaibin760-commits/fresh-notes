import './helpers/browser-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncChk, paintNoteColors, restyleNotes } from '../r/card.js';
import { state } from '../r/store.js';
import { COLORS, DARK_TINTS, DARK_DOTS, CHECK_STRONG, hexToRgb, rgbHex } from '../r/palette.js';
import { makeEl, boardEl } from './helpers/browser-env.mjs';

// 搭一张假卡片：tint 颜色层 + 5 个色点，paintNoteColors 就操作这几处
function makeMockCard(n) {
  const el = makeEl();
  el.dataset.id = n.id;
  const tint = makeEl();
  const dots = Array.from({ length: COLORS.length }, () => makeEl('button'));
  el.querySelector = (sel) => (sel === '.tint' ? tint : null);
  el.querySelectorAll = (sel) => (sel === '.dots .dot' ? dots : []);
  return { el, tint, dots };
}

function resetTheme(mode = 'multi', appearance = 'light') {
  state.theme = { mode, color: 0, custom: null, appearance, density: 'standard' };
}

// ---------- syncChk ----------
test('syncChk 未完成：aria-pressed=false、无 on 类、文案为标记为已完成', () => {
  const chk = makeEl('button');
  syncChk(chk, { done: false });
  assert.equal(chk.getAttribute('aria-pressed'), 'false');
  assert.equal(chk.classList.contains('on'), false);
  assert.match(chk.title, /已完成/);
});

test('syncChk 完成：aria-pressed=true、加 on 类', () => {
  const chk = makeEl('button');
  syncChk(chk, { done: true });
  assert.equal(chk.getAttribute('aria-pressed'), 'true');
  assert.equal(chk.classList.contains('on'), true);
  assert.match(chk.title, /未完成/);
});

// ---------- paintNoteColors：多彩浅色 ----------
test('paintNoteColors 多彩浅色：底色取 COLORS、同号色点选中、勾选色落变量', () => {
  resetTheme('multi', 'light');
  const n = { id: 'a', color: 2, kind: 'note', done: false };
  const { el, tint, dots } = makeMockCard(n);
  paintNoteColors(el, n);
  assert.equal(tint.style._props['--tint-c'], COLORS[2]);
  assert.equal(dots[2].classList.contains('on'), true);
  assert.equal(dots[0].classList.contains('on'), false);
  // 浅色色点背景就是粉彩本身
  assert.equal(dots[1].style.background, COLORS[1]);
  // 勾选框浓色 = CHECK_STRONG 同号
  const expected = rgbHex(hexToRgb(CHECK_STRONG[2]));
  assert.equal(el.style._props['--chk-c'], expected);
});

// ---------- paintNoteColors：多彩深色 ----------
test('paintNoteColors 多彩深色：底色取 DARK_TINTS、色点取 DARK_DOTS', () => {
  resetTheme('multi', 'dark');
  const n = { id: 'a', color: 1, kind: 'note', done: false };
  const { el, tint, dots } = makeMockCard(n);
  paintNoteColors(el, n);
  assert.equal(tint.style._props['--tint-c'], DARK_TINTS[1]);
  assert.equal(dots[1].classList.contains('on'), true);
  assert.equal(dots[3].style.background, DARK_DOTS[3]);
  const expected = rgbHex(hexToRgb(DARK_DOTS[1]));
  assert.equal(el.style._props['--chk-c'], expected);
});

// ---------- paintNoteColors：单色模式 ----------
test('paintNoteColors 单色模式：底色引用 --mono-tint、移除卡片级勾选色变量', () => {
  resetTheme('mono', 'light');
  const n = { id: 'a', color: 0, kind: 'note', done: false };
  const { el, tint } = makeMockCard(n);
  el.style.setProperty('--chk-c', 'old'); // 模拟之前多彩模式留下的值
  paintNoteColors(el, n);
  assert.equal(tint.style._props['--tint-c'], 'var(--mono-tint)');
  assert.equal('--chk-c' in el.style._props, false, '单色档应移除 --chk-c 回落全局');
});

test('paintNoteColors 换色后选中色点跟随移动', () => {
  resetTheme('multi', 'light');
  const n = { id: 'a', color: 0, kind: 'note', done: false };
  const { el, tint, dots } = makeMockCard(n);
  paintNoteColors(el, n);
  assert.equal(dots[0].classList.contains('on'), true);
  n.color = 4;
  paintNoteColors(el, n);
  assert.equal(dots[0].classList.contains('on'), false);
  assert.equal(dots[4].classList.contains('on'), true);
  assert.equal(tint.style._props['--tint-c'], COLORS[4]);
});

// ---------- restyleNotes ----------
test('restyleNotes 按 board 里每张卡的 data-id 就地重新上色', () => {
  resetTheme('multi', 'light');
  state.notes = [
    { id: 'a', color: 0, kind: 'note', done: false },
    { id: 'b', color: 3, kind: 'note', done: false },
  ];
  const cardA = makeMockCard(state.notes[0]); cardA.el.dataset.id = 'a';
  const cardB = makeMockCard(state.notes[1]); cardB.el.dataset.id = 'b';
  boardEl.querySelectorAll = (sel) => sel === '.note' ? [cardA.el, cardB.el] : [];
  restyleNotes();
  assert.equal(cardA.tint.style._props['--tint-c'], COLORS[0]);
  assert.equal(cardB.tint.style._props['--tint-c'], COLORS[3]);
  boardEl.querySelectorAll = () => [];
});
