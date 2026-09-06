import './helpers/browser-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  state, listeners, resolvedAppearance, applyTheme, applyRemoteNotes,
  onCardReturned, restoreFromTrash, saveNow, saveSoon, loadNotesIntoState,
} from '../r/store.js';

function resetState() {
  state.notes = [];
  state.trash = [];
  state.revision = 0;
  state.seq = 0;
  state.theme = { mode: 'multi', color: 0, custom: null, appearance: 'auto', density: 'standard' };
  document.activeElement = null;
}

function immediate(value) {
  return { then(resolve) { resolve(value); } };
}

function withFakeTimers(body) {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const tasks = new Map();
  let next = 0;
  globalThis.setTimeout = (fn) => { const id = ++next; tasks.set(id, fn); return id; };
  globalThis.clearTimeout = (id) => tasks.delete(id);
  try {
    body({ runAll: () => { for (const fn of [...tasks.values()]) fn(); tasks.clear(); } });
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
}

test('defaults use an empty board and the automatic light appearance', () => {
  resetState();
  assert.deepEqual(state.notes, []);
  assert.equal(resolvedAppearance(), 'light');
});

test('applyTheme writes the selected view settings to the document', () => {
  resetState();
  state.theme = { ...state.theme, appearance: 'dark', mode: 'mono', density: 'compact' };
  applyTheme();
  assert.equal(document.documentElement.dataset.appearance, 'dark');
  assert.equal(document.documentElement.dataset.mode, 'mono');
  assert.equal(document.documentElement.dataset.density, 'compact');
});

test('saveSoon debounces and saveNow cancels the pending debounce', () => {
  resetState();
  let saves = 0;
  window.api.saveNotes = () => immediate(true);
  withFakeTimers(({ runAll }) => {
    saveSoon();
    saveSoon();
    assert.equal(saves, 0);
    window.api.saveNotes = () => { saves++; return immediate(true); };
    saveNow();
    runAll();
  });
  assert.equal(saves, 1);
});

test('remote changes preserve text being edited locally and advance the revision', () => {
  resetState();
  state.notes = [{ id: 'a', text: 'local text', color: 0, kind: 'note', done: false }];
  document.activeElement = { closest: () => ({ dataset: { id: 'a' } }) };
  applyRemoteNotes({ notes: [{ id: 'a', text: 'remote text', color: 2, kind: 'todo', done: true }], trash: [] }, 4);
  assert.equal(state.notes[0].text, 'local text');
  assert.equal(state.notes[0].color, 2);
  assert.equal(state.revision, 4);
});

test('a detached card restored from trash remains detached', () => {
  resetState();
  state.trash = [{ id: 'a', text: 'undo', color: 0, kind: 'note', done: false, deletedAt: 1 }];
  const restored = restoreFromTrash('a', true);
  assert.equal(restored.detached, true);
  assert.equal('deletedAt' in restored, false);
});

test('returning a card clears its detached marker and retains its bounds', () => {
  resetState();
  state.notes = [{ id: 'a', text: '', color: 0, kind: 'note', done: false, detached: true }];
  onCardReturned('a', { x: 1, y: 2, width: 300, height: 200 });
  assert.equal('detached' in state.notes[0], false);
  assert.equal(state.notes[0].bounds.width, 300);
});

test('a late disk response does not replace synchronized state', () => {
  resetState();
  applyRemoteNotes({ notes: [{ id: 'sync', text: 'newer' }], trash: [] }, 7);
  window.api.loadNotes = () => immediate({ notes: [{ id: 'disk', text: 'older' }], trash: [], revision: 1 });
  loadNotesIntoState();
  assert.equal(state.notes[0].id, 'sync');
  assert.equal(state.revision, 7);
  listeners.notesChanged = () => {};
});
