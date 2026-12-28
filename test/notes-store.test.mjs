import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mergeSnapshots } from '../r/sync-merge.js';

const require = createRequire(import.meta.url);
const { createJsonStorage } = require('../main/json-storage.js');
const { createNotesStore, validateSnapshot } = require('../main/notes-store.js');

const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function temporaryDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-notes-'));
  temporaryDirectories.push(directory);
  return directory;
}

function note(id, text = '') {
  return { id, text, color: 0, kind: 'note', done: false };
}

function createStore(directory, options = {}) {
  return createNotesStore({
    userDataPath: directory,
    jsonStorage: createJsonStorage(),
    mergeSnapshots,
    ...options,
  });
}

test('validateSnapshot rejects malformed records and duplicate ids across trash', () => {
  assert.equal(validateSnapshot({ notes: [note('a')], trash: [], revision: 0 }), true);
  assert.equal(validateSnapshot({ notes: [{ id: 'a' }], trash: [], revision: 0 }), false);
  assert.equal(validateSnapshot({ notes: [note('a')], trash: [note('a')], revision: 0 }), false);
  assert.equal(validateSnapshot({ notes: [note('a')], trash: [], revision: -1 }), false);
});

test('load falls back to the previous atomic backup and preserves the corrupt file', () => {
  const directory = temporaryDirectory();
  const file = path.join(directory, 'notes.json');
  fs.writeFileSync(file, '{broken', 'utf8');
  fs.writeFileSync(file + '.bak', JSON.stringify({ v: 1, notes: [note('safe')], trash: [] }), 'utf8');
  const logs = [];
  const store = createStore(directory, { logCrash: (message) => logs.push(message) });

  const loaded = store.load();

  assert.equal(loaded.notes[0].id, 'safe');
  assert.equal(fs.readFileSync(file + '.corrupt', 'utf8'), '{broken');
  assert.match(logs[0], /解析失败/);
});

test('load rejects schema-invalid notes.json, preserves it, and falls back to backup', () => {
  const directory = temporaryDirectory();
  const file = path.join(directory, 'notes.json');
  const invalidContent = JSON.stringify({ v: 1, notes: [{ id: 'bad' }], trash: [] });
  fs.writeFileSync(file, invalidContent, 'utf8');
  fs.writeFileSync(file + '.bak', JSON.stringify({ v: 1, notes: [note('safe')], trash: [] }), 'utf8');
  const logs = [];
  const store = createStore(directory, { logCrash: (message) => logs.push(message) });

  const loaded = store.load();

  assert.equal(loaded.notes[0].id, 'safe');
  assert.equal(fs.readFileSync(file + '.corrupt', 'utf8'), invalidContent);
  assert.match(logs[0], /结构校验失败/);
});

test('valid saves are atomic, versioned and backed up', () => {
  const directory = temporaryDirectory();
  let clock = Date.UTC(2026, 0, 1);
  const store = createStore(directory, { now: () => clock, backupIntervalMs: 0 });
  store.load();

  const first = store.saveIncoming({ notes: [note('a', 'one')], trash: [], revision: 0 });
  clock += 1000;
  const second = store.saveIncoming({ notes: [note('a', 'two')], trash: [], revision: 1 });
  const disk = JSON.parse(fs.readFileSync(path.join(directory, 'notes.json'), 'utf8'));

  assert.equal(first.ok, true);
  assert.equal(second.revision, 2);
  assert.equal(disk.v, 1);
  assert.equal(disk.notes[0].text, 'two');
  assert.equal(fs.existsSync(path.join(directory, 'notes.json.tmp')), false);
  assert.equal(fs.readdirSync(path.join(directory, 'backups')).length, 2);
});

test('invalid incoming data cannot replace a valid notes file', () => {
  const directory = temporaryDirectory();
  const store = createStore(directory);
  store.load();
  store.saveIncoming({ notes: [note('a', 'safe')], trash: [], revision: 0 });
  const before = fs.readFileSync(path.join(directory, 'notes.json'), 'utf8');

  const result = store.saveIncoming({ notes: [{ id: 'bad' }], trash: [], revision: 1 });

  assert.equal(result.ok, false);
  assert.equal(result.invalid, true);
  assert.equal(fs.readFileSync(path.join(directory, 'notes.json'), 'utf8'), before);
});

test('stale windows merge independent edits against their shared revision', () => {
  const directory = temporaryDirectory();
  const store = createStore(directory);
  store.load();
  store.saveIncoming({ notes: [note('a', 'A0'), note('b', 'B0')], trash: [], revision: 0 });
  store.saveIncoming({ notes: [note('a', 'A1'), note('b', 'B0')], trash: [], revision: 1 });

  const merged = store.saveIncoming({ notes: [note('a', 'A0'), note('b', 'B1')], trash: [], revision: 1 });

  assert.equal(merged.ok, true);
  assert.equal(merged.merged, true);
  assert.deepEqual(merged.data.notes.map(({ id, text }) => [id, text]), [['a', 'A1'], ['b', 'B1']]);
});

test('a revision older than retained history is rejected without overwriting data', () => {
  const directory = temporaryDirectory();
  const store = createStore(directory, { historyLimit: 2 });
  store.load();
  store.saveIncoming({ notes: [note('a', 'one')], trash: [], revision: 0 });
  store.saveIncoming({ notes: [note('a', 'two')], trash: [], revision: 1 });

  const result = store.saveIncoming({ notes: [note('a', 'stale')], trash: [], revision: 0 });

  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(store.current().notes[0].text, 'two');
});
