import './helpers/browser-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state, restoreFromTrash } from '../r/store.js';

test('restoring from a detached window keeps the card detached', () => {
  state.notes = [];
  state.trash = [{ id: 'a', text: 'undo', color: 0, kind: 'note', done: false, deletedAt: Date.now() }];

  const restored = restoreFromTrash('a', true);

  assert.equal(restored.detached, true);
  assert.equal('deletedAt' in restored, false);
  assert.equal(state.trash.length, 0);
});
