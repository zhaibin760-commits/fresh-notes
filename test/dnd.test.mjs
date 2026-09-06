import './helpers/browser-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reorderFromDom } from '../r/dnd.js';
import { state } from '../r/store.js';
import { boardEl } from './helpers/browser-env.mjs';

// 用 id 列表模拟 board 里 .note 的 DOM 顺序
function setDomOrder(ids) {
  boardEl.querySelectorAll = (sel) =>
    sel === '.note' ? ids.map((id) => ({ dataset: { id } })) : [];
}
function ids() { return state.notes.map((n) => n.id); }

test('reorderFromDom：DOM 顺序与数据一致时返回 false 且不改顺序', () => {
  state.notes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  setDomOrder(['a', 'b', 'c']);
  assert.equal(reorderFromDom(), false);
  assert.deepEqual(ids(), ['a', 'b', 'c']);
});

test('reorderFromDom：DOM 换位后按新顺序重排并返回 true', () => {
  state.notes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  setDomOrder(['c', 'a', 'b']); // c 被拖到最前
  assert.equal(reorderFromDom(), true);
  assert.deepEqual(ids(), ['c', 'a', 'b']);
});

test('reorderFromDom：拆出的卡不在 DOM 里，占住原槽位不丢', () => {
  // b 拆成了小窗（不在主板 DOM），可见卡 a/c 换位成 c,a；b 应留在它原来的槽位
  state.notes = [{ id: 'a' }, { id: 'b', detached: true }, { id: 'c' }];
  setDomOrder(['c', 'a']);
  assert.equal(reorderFromDom(), true);
  assert.deepEqual(ids(), ['c', 'b', 'a'], '拆出的 b 不能被拖拽挤掉或挪位');
});

test('reorderFromDom：DOM 出现数据里找不到的 id 时安全拒绝', () => {
  state.notes = [{ id: 'a' }, { id: 'b' }];
  setDomOrder(['a', 'ghost']); // ghost 已被删但 DOM 没更新的边界情况
  assert.equal(reorderFromDom(), false);
  assert.deepEqual(ids(), ['a', 'b'], '拒绝重排，原顺序不动');
});

test('reorderFromDom：相邻两张卡互换', () => {
  state.notes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  setDomOrder(['a', 'c', 'b', 'd']); // b 和 c 互换
  assert.equal(reorderFromDom(), true);
  assert.deepEqual(ids(), ['a', 'c', 'b', 'd']);
});
