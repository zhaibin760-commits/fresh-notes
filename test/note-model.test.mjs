import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTheme, normalizeNotes, mergeInto, migrateNote, parseImportText, NOTE_SCHEMA_VERSION } from '../r/note-model.js';

// ---------- normalizeTheme ----------
test('normalizeTheme 全默认值', () => {
  const t = normalizeTheme(null);
  assert.equal(t.mode, 'multi');
  assert.equal(t.color, 0);
  assert.equal(t.custom, null);
  assert.equal(t.appearance, 'auto');
  assert.equal(t.density, 'standard');
});

test('normalizeTheme 只保留认识的键', () => {
  const t = normalizeTheme({ mode: 'mono', color: 2, custom: '#ff0000', appearance: 'dark', density: 'compact', evil: 'injected' });
  assert.equal(t.mode, 'mono');
  assert.equal(t.color, 2);
  assert.equal(t.custom, '#ff0000');
  assert.equal(t.appearance, 'dark');
  assert.equal(t.density, 'compact');
  assert.equal(t.evil, undefined);
});

test('normalizeTheme 非法 mode 回 multi', () => {
  assert.equal(normalizeTheme({ mode: 'rainbow' }).mode, 'multi');
});

test('normalizeTheme 非法 color 回 0', () => {
  assert.equal(normalizeTheme({ color: -1 }).color, 0);
  assert.equal(normalizeTheme({ color: 99 }).color, 0);
  assert.equal(normalizeTheme({ color: '2' }).color, 0);
  assert.equal(normalizeTheme({ color: 2.5 }).color, 0);
});

test('normalizeTheme custom 只认颜色字面量', () => {
  assert.equal(normalizeTheme({ custom: '#abc' }).custom, '#abc');
  assert.equal(normalizeTheme({ custom: '#aabbcc' }).custom, '#aabbcc');
  assert.equal(normalizeTheme({ custom: '#aabbccdd' }).custom, '#aabbccdd');
  assert.equal(normalizeTheme({ custom: 'red' }).custom, null);
  assert.equal(normalizeTheme({ custom: '#gggggg' }).custom, null);
  assert.equal(normalizeTheme({ custom: 123 }).custom, null);
});

test('normalizeTheme 非法 appearance 回 auto', () => {
  assert.equal(normalizeTheme({ appearance: 'blue' }).appearance, 'auto');
});

test('normalizeTheme 非法 density 回 standard', () => {
  assert.equal(normalizeTheme({ density: 'huge' }).density, 'standard');
});

// ---------- normalizeNotes ----------
test('normalizeNotes 非数组返回空数组', () => {
  assert.deepEqual(normalizeNotes(null), []);
  assert.deepEqual(normalizeNotes('not array'), []);
  assert.deepEqual(normalizeNotes({}), []);
  assert.deepEqual(normalizeNotes(undefined), []);
});

test('normalizeNotes 基本字段透传', () => {
  const notes = normalizeNotes([{ id: 'a', text: 'hello', color: 2, kind: 'todo', done: true }]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].id, 'a');
  assert.equal(notes[0].text, 'hello');
  assert.equal(notes[0].color, 2);
  assert.equal(notes[0].kind, 'todo');
  assert.equal(notes[0].done, true);
});

test('normalizeNotes 缺失字段补默认', () => {
  const notes = normalizeNotes([{ id: 'a' }]);
  assert.equal(notes[0].text, '');
  assert.equal(notes[0].color, 0);
  assert.equal(notes[0].kind, 'note');
  assert.equal(notes[0].done, false);
});

test('parseImportText preserves recyclable notes in a full export', () => {
  const parsed = parseImportText(JSON.stringify({
    notes: [{ id: 'active', text: 'keep' }],
    trash: [{ id: 'deleted', text: 'restore me', deletedAt: 123 }],
  }));

  assert.equal(parsed.imported, 2);
  assert.deepEqual(parsed.notes.map((n) => n.id), ['active']);
  assert.deepEqual(parsed.trash.map((n) => n.id), ['deleted']);
  assert.equal(parsed.trash[0].deletedAt, 123);
});

test('normalizeNotes 非对象条目跳过', () => {
  const notes = normalizeNotes([null, 'string', 123, { id: 'a' }]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].id, 'a');
});

test('normalizeNotes 缺失 id 生成 legacy-N', () => {
  const notes = normalizeNotes([{ text: 'no id' }, { text: 'also no id' }]);
  assert.equal(notes[0].id, 'legacy-0');
  assert.equal(notes[1].id, 'legacy-1');
});

test('normalizeNotes 重复 id 加波浪号去重', () => {
  const notes = normalizeNotes([{ id: 'x' }, { id: 'x' }, { id: 'x' }]);
  assert.equal(notes[0].id, 'x');
  assert.equal(notes[1].id, 'x~');
  assert.equal(notes[2].id, 'x~~');
});

test('normalizeNotes 非法 kind 回 note', () => {
  assert.equal(normalizeNotes([{ id: 'a', kind: 'video' }])[0].kind, 'note');
});

test('normalizeNotes 保留 detached 标记', () => {
  const notes = normalizeNotes([{ id: 'a', detached: true }]);
  assert.equal(notes[0].detached, true);
});

test('normalizeNotes detached 为 false 时不保留该键', () => {
  const notes = normalizeNotes([{ id: 'a', detached: false }]);
  assert.equal('detached' in notes[0], false);
});

test('normalizeNotes 保留合法 bounds', () => {
  const b = { x: 10, y: 20, width: 300, height: 400 };
  const notes = normalizeNotes([{ id: 'a', bounds: b }]);
  assert.deepEqual(notes[0].bounds, b);
});

test('normalizeNotes 丢弃非法 bounds', () => {
  assert.equal('bounds' in normalizeNotes([{ id: 'a', bounds: { x: 10, y: 'bad' } }])[0], false);
  assert.equal('bounds' in normalizeNotes([{ id: 'a', bounds: null }])[0], false);
});

test('normalizeNotes text 非字符串转空串', () => {
  assert.equal(normalizeNotes([{ id: 'a', text: 123 }])[0].text, '');
  assert.equal(normalizeNotes([{ id: 'a', text: null }])[0].text, '');
});

test('normalizeNotes color 负数回 0，超大值保留（selIndex 取模）', () => {
  assert.equal(normalizeNotes([{ id: 'a', color: -1 }])[0].color, 0);
  assert.equal(normalizeNotes([{ id: 'a', color: 99 }])[0].color, 99);
});

test('normalizeNotes 保持原始顺序', () => {
  const notes = normalizeNotes([{ id: 'c' }, { id: 'a' }, { id: 'b' }]);
  assert.deepEqual(notes.map(n => n.id), ['c', 'a', 'b']);
});

// ---------- mergeInto ----------
test('mergeInto 就地写字段并返回同一对象', () => {
  const keep = { id: 'a', text: 'old', color: 0, kind: 'note', done: false };
  const n = { id: 'a', text: 'new', color: 1, kind: 'todo', done: true };
  const result = mergeInto(keep, n, false);
  assert.equal(result, keep);
  assert.equal(keep.text, 'new');
  assert.equal(keep.color, 1);
  assert.equal(keep.kind, 'todo');
  assert.equal(keep.done, true);
});

test('mergeInto keepText=true 时保住正在编辑的文本', () => {
  const keep = { id: 'a', text: '正在编辑', color: 0, kind: 'note', done: false };
  const n = { id: 'a', text: '远端旧文本', color: 1, kind: 'todo', done: true };
  mergeInto(keep, n, true);
  assert.equal(keep.text, '正在编辑');
  assert.equal(keep.color, 1); // 其他字段照常更新
  assert.equal(keep.kind, 'todo');
});

test('mergeInto detached 标记同步添加和删除', () => {
  const keep = { id: 'a', text: '', color: 0, kind: 'note', done: false };
  mergeInto(keep, { id: 'a', text: '', color: 0, kind: 'note', done: false, detached: true }, false);
  assert.equal(keep.detached, true);
  mergeInto(keep, { id: 'a', text: '', color: 0, kind: 'note', done: false }, false);
  assert.equal('detached' in keep, false);
});

test('mergeInto bounds 同步添加和删除', () => {
  const keep = { id: 'a', text: '', color: 0, kind: 'note', done: false };
  const b = { x: 1, y: 2, width: 3, height: 4 };
  mergeInto(keep, { id: 'a', text: '', color: 0, kind: 'note', done: false, bounds: b }, false);
  assert.deepEqual(keep.bounds, b);
  mergeInto(keep, { id: 'a', text: '', color: 0, kind: 'note', done: false }, false);
  assert.equal('bounds' in keep, false);
});

// ---------- 数据版本化 / 迁移 ----------
test('NOTE_SCHEMA_VERSION 是正整数', () => {
  assert.equal(Number.isInteger(NOTE_SCHEMA_VERSION), true);
  assert.ok(NOTE_SCHEMA_VERSION >= 1);
});

test('migrateNote 对同一对象幂等（多次迁移结果一致）', () => {
  const x = { id: 'a', text: 'hi', color: 1, kind: 'note', done: false };
  const once = migrateNote({ ...x });
  const twice = migrateNote(migrateNote({ ...x }));
  assert.deepEqual(once, twice);
});

test('normalizeNotes 对每条数据走迁移（缺字段仍能补齐）', () => {
  // 模拟旧版本数据：只有 id 和 text，其余字段缺失，迁移 + normalize 后字段完整
  const notes = normalizeNotes([{ id: 'old', text: '旧便签' }]);
  assert.equal(notes[0].id, 'old');
  assert.equal(notes[0].text, '旧便签');
  assert.equal(notes[0].color, 0);
  assert.equal(notes[0].kind, 'note');
  assert.equal(notes[0].done, false);
});

test('normalizeNotes 与 mergeInto 保留并同步 collapsed 标记', () => {
  const [folded] = normalizeNotes([{ id: 'c1', text: 'long', collapsed: true }]);
  assert.equal(folded.collapsed, true);
  const [expanded] = normalizeNotes([{ id: 'c2', text: 'short', collapsed: false }]);
  assert.equal('collapsed' in expanded, false);

  const keep = { id: 'c1', text: 'long', color: 0, kind: 'note', done: false };
  mergeInto(keep, { ...keep, collapsed: true }, false);
  assert.equal(keep.collapsed, true);
  mergeInto(keep, { ...keep, collapsed: false }, false);
  assert.equal('collapsed' in keep, false);
});
