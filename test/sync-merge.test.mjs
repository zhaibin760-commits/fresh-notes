import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSnapshots } from '../r/sync-merge.js';

const note = (id, text) => ({ id, text, color: 0, kind: 'note', done: false });

test('mergeSnapshots keeps independent edits made from the same revision', () => {
  const base = { notes: [note('a', 'before A'), note('b', 'before B')], trash: [] };
  const current = { notes: [note('a', 'after A'), note('b', 'before B')], trash: [] };
  const incoming = { notes: [note('a', 'before A'), note('b', 'after B')], trash: [] };

  const merged = mergeSnapshots(base, current, incoming);
  assert.deepEqual(merged.notes.map((n) => [n.id, n.text]), [['a', 'after A'], ['b', 'after B']]);
});

test('mergeSnapshots keeps a delete when the other window did not change that note', () => {
  const base = { notes: [note('a', 'keep'), note('b', 'remove')], trash: [] };
  const current = { notes: [note('a', 'keep')], trash: [{ ...note('b', 'remove'), deletedAt: 1 }] };
  const incoming = { notes: [note('a', 'edited'), note('b', 'remove')], trash: [] };

  const merged = mergeSnapshots(base, current, incoming);
  assert.deepEqual(merged.notes.map((n) => [n.id, n.text]), [['a', 'edited']]);
  assert.deepEqual(merged.trash.map((n) => n.id), ['b']);
});

test('mergeSnapshots uses the incoming edit when both windows changed the same note', () => {
  const base = { notes: [note('a', 'before')], trash: [] };
  const current = { notes: [note('a', 'first edit')], trash: [] };
  const incoming = { notes: [note('a', 'later edit')], trash: [] };

  assert.equal(mergeSnapshots(base, current, incoming).notes[0].text, 'later edit');
});

test('mergeSnapshots treats identical notes with different key order as unchanged', () => {
  const base = { notes: [{ id: 'a', text: 'same', color: 0, kind: 'note', done: false }], trash: [] };
  const current = { notes: [{ id: 'a', text: 'updated', color: 0, kind: 'note', done: false }], trash: [] };
  const incoming = { notes: [{ done: false, kind: 'note', color: 0, text: 'same', id: 'a' }], trash: [] };

  assert.equal(mergeSnapshots(base, current, incoming).notes[0].text, 'updated');
});
