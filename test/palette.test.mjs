import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb, rgbHex, inkOn, monoTint, chkFill, ACCENTS, COLORS, DARK_TINTS, DARK_DOTS, CHECK_STRONG } from '../r/palette.js';

// ---------- hexToRgb ----------
test('hexToRgb 解析6位hex', () => {
  assert.deepEqual(hexToRgb('#5a94e8'), [90, 148, 232]);
});

test('hexToRgb 解析3位hex', () => {
  assert.deepEqual(hexToRgb('#abc'), [170, 187, 204]);
});

test('hexToRgb 带#和不带#都支持', () => {
  assert.deepEqual(hexToRgb('5a94e8'), [90, 148, 232]);
});

test('hexToRgb 非法输入返回null', () => {
  assert.equal(hexToRgb('not-a-color'), null);
  assert.equal(hexToRgb('#12'), null);
  assert.equal(hexToRgb(''), null);
  assert.equal(hexToRgb(null), null);
});

test('hexToRgb 8位hex丢弃alpha', () => {
  assert.deepEqual(hexToRgb('#5a94e8ff'), [90, 148, 232]);
});

test('hexToRgb 4位hex丢弃alpha', () => {
  assert.deepEqual(hexToRgb('#abcf'), [170, 187, 204]);
});

// ---------- rgbHex ----------
test('rgbHex 转回6位hex', () => {
  assert.equal(rgbHex([90, 148, 232]), '#5a94e8');
});

test('rgbHex 四舍五入并补零', () => {
  assert.equal(rgbHex([0, 5, 15]), '#00050f');
});

// ---------- inkOn ----------
test('inkOn 深色底用白字', () => {
  assert.equal(inkOn([20, 26, 32]), '#ffffff');
});

test('inkOn 浅色底用深墨', () => {
  assert.equal(inkOn([255, 255, 255]), '#141a20');
});

test('inkOn 中蓝底用深墨（白字对比度 3.22 低于深墨 5.53）', () => {
  assert.equal(inkOn([90, 148, 232]), '#141a20');
});

test('inkOn 深蓝底用白字', () => {
  assert.equal(inkOn([30, 40, 80]), '#ffffff');
});

test('inkOn 近黄底用深墨（白字对比度不够）', () => {
  assert.equal(inkOn([255, 230, 150]), '#141a20');
});

// ---------- chkFill ----------
test('chkFill 浅档压深配白勾', () => {
  // 70% accent + 30% ink(#141a20)
  const fill = chkFill([90, 148, 232], false);
  assert.deepEqual(fill.map(v => Math.round(v)), [69, 111, 172]);
});

test('chkFill 深档提亮配深墨', () => {
  // 30% white + 70% accent：R=0.3*255+0.7*90=139.5→140
  const fill = chkFill([90, 148, 232], true);
  assert.deepEqual(fill.map(v => Math.round(v)), [140, 180, 239]);
});

// ---------- monoTint ----------
test('monoTint 预设色直接通过（浅档）', () => {
  const result = monoTint([90, 148, 232], false);
  assert.match(result, /^#[0-9a-f]{6}$/);
});

test('monoTint 预设色直接通过（深档）', () => {
  const result = monoTint([90, 148, 232], true);
  assert.match(result, /^#[0-9a-f]{6}$/);
});

test('monoTint 浅档只收回比预设更暗的色（#000000 被收回）', () => {
  // 浅档闸门：比最暗预设还暗的才收回。#000000 混出来比预设暗，应被收回
  const result = monoTint([0, 0, 0], false);
  assert.notEqual(result, '#8c8c8c'); // 0.45*0+0.55*255=140 → #8c8c8c 是未收回的值
});

test('monoTint 浅档近白色原样通过（比预设亮，深墨字够用）', () => {
  const result = monoTint([255, 255, 255], false);
  assert.equal(result, '#ffffff');
});

test('monoTint 近黑色自定义色被收回边界（深档）', () => {
  const result = monoTint([0, 0, 0], true);
  assert.notEqual(result, '#212225');
});

test('monoTint 所有预设色都能通过闸门', () => {
  for (const c of ACCENTS) {
    const rgb = hexToRgb(c);
    assert.ok(rgb, `ACCENTS 里的 ${c} 应该能解析`);
    const light = monoTint(rgb, false);
    const dark = monoTint(rgb, true);
    assert.match(light, /^#[0-9a-f]{6}$/);
    assert.match(dark, /^#[0-9a-f]{6}$/);
  }
});

// ---------- 色板常量 ----------
test('ACCENTS 有8个预设色且都是合法hex', () => {
  assert.equal(ACCENTS.length, 8);
  for (const c of ACCENTS) assert.match(c, /^#[0-9a-f]{6}$/);
});

test('COLORS / DARK_TINTS / DARK_DOTS / CHECK_STRONG 都是5个一组', () => {
  assert.equal(COLORS.length, 5);
  assert.equal(DARK_TINTS.length, 5);
  assert.equal(DARK_DOTS.length, 5);
  assert.equal(CHECK_STRONG.length, 5);
});
