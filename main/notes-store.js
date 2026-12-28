const fs = require('fs');
const path = require('path');

const NOTES_SCHEMA_VERSION = 1;
const DEFAULT_HISTORY_LIMIT = 40;
const DEFAULT_BACKUP_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_BACKUP_LIMIT = 5;

function unwrapNotes(data) {
  if (Array.isArray(data)) return { notes: data, trash: [] };
  if (data && Array.isArray(data.notes)) {
    return { notes: data.notes, trash: Array.isArray(data.trash) ? data.trash : [] };
  }
  return null;
}

function isFiniteBounds(bounds) {
  return bounds && typeof bounds === 'object' &&
    [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) &&
    bounds.width > 0 && bounds.height > 0;
}

function isValidNote(note) {
  if (!note || typeof note !== 'object' || Array.isArray(note)) return false;
  if (typeof note.id !== 'string' || !note.id || note.id.length > 1024) return false;
  if (typeof note.text !== 'string') return false;
  if (!Number.isInteger(note.color) || note.color < 0) return false;
  if (note.kind !== 'note' && note.kind !== 'todo') return false;
  if (typeof note.done !== 'boolean') return false;
  if ('detached' in note && typeof note.detached !== 'boolean') return false;
  if ('collapsed' in note && typeof note.collapsed !== 'boolean') return false;
  if ('deletedAt' in note && !Number.isFinite(note.deletedAt)) return false;
  if ('bounds' in note && !isFiniteBounds(note.bounds)) return false;
  return true;
}

function validateSnapshot(data) {
  if (!data || !Array.isArray(data.notes) || !Array.isArray(data.trash)) return false;
  if (!Number.isInteger(data.revision) || data.revision < 0) return false;
  const ids = new Set();
  for (const note of [...data.notes, ...data.trash]) {
    if (!isValidNote(note) || ids.has(note.id)) return false;
    ids.add(note.id);
  }
  return true;
}

function cloneSnapshot(notes, trash) {
  return JSON.parse(JSON.stringify({ notes, trash }));
}

function createNotesStore({
  userDataPath,
  jsonStorage,
  mergeSnapshots,
  logCrash,
  fsImpl = fs,
  pathImpl = path,
  now = Date.now,
  historyLimit = DEFAULT_HISTORY_LIMIT,
  backupIntervalMs = DEFAULT_BACKUP_INTERVAL_MS,
  backupLimit = DEFAULT_BACKUP_LIMIT,
} = {}) {
  if (!userDataPath || !jsonStorage || typeof mergeSnapshots !== 'function') {
    throw new TypeError('userDataPath, jsonStorage and mergeSnapshots are required');
  }

  const notesFile = pathImpl.join(userDataPath, 'notes.json');
  const backupDirectory = pathImpl.join(userDataPath, 'backups');
  let notes = [];
  let trash = [];
  let revision = 0;
  let lastBackupTime = 0;
  const history = new Map();

  function snapshot() {
    return cloneSnapshot(notes, trash);
  }

  function remember() {
    history.set(revision, snapshot());
    while (history.size > historyLimit) history.delete(history.keys().next().value);
  }

  function readShape(file) {
    const shape = unwrapNotes(jsonStorage.read(file));
    if (!shape) return null;
    return validateSnapshot({ ...shape, revision: 0 }) ? shape : null;
  }

  function load() {
    notes = [];
    trash = [];
    revision = 0;
    history.clear();

    if (fsImpl.existsSync(notesFile)) {
      let primary = null;
      try {
        primary = readShape(notesFile);
        if (!primary) logCrash?.('notes.json 结构校验失败，回退备份');
      } catch (error) {
        logCrash?.('notes.json 解析失败，回退备份: ' + error.message);
      }

      if (primary) {
        notes = primary.notes;
        trash = primary.trash;
      } else {
        try { fsImpl.copyFileSync(notesFile, notesFile + '.corrupt'); } catch { /* Best effort. */ }
        try {
          const backup = readShape(notesFile + '.bak');
          if (backup) {
            notes = backup.notes;
            trash = backup.trash;
          }
        } catch {
          // No usable backup leaves a safe empty store.
        }
      }
    }

    remember();
    return { ...snapshot(), revision };
  }

  function createBackup() {
    try {
      const timestamp = now();
      if (timestamp - lastBackupTime < backupIntervalMs) return;
      fsImpl.mkdirSync(backupDirectory, { recursive: true });
      const stamp = new Date(timestamp).toISOString().replace(/[:.]/g, '-').slice(0, 19);
      fsImpl.copyFileSync(notesFile, pathImpl.join(backupDirectory, 'notes-' + stamp + '.json'));
      lastBackupTime = timestamp;

      const files = fsImpl.readdirSync(backupDirectory)
        .filter((name) => name.startsWith('notes-') && name.endsWith('.json'))
        .sort();
      while (files.length > backupLimit) {
        try { fsImpl.unlinkSync(pathImpl.join(backupDirectory, files.shift())); } catch { /* Keep it. */ }
      }
    } catch (error) {
      console.warn('自动备份失败（不影响正常保存）:', error.message);
    }
  }

  function persist(nextNotes, nextTrash) {
    try {
      // Keep the latest in memory even if the disk is temporarily unavailable.
      notes = nextNotes;
      trash = nextTrash;
      jsonStorage.writeAtomic(notesFile, { v: NOTES_SCHEMA_VERSION, notes, trash });
      createBackup();
      return true;
    } catch (error) {
      logCrash?.('便签保存失败（磁盘错误或权限不足）: ' + error.message);
      return false;
    }
  }

  function commit(nextNotes, nextTrash) {
    if (!persist(nextNotes, nextTrash)) return null;
    revision++;
    remember();
    return { data: snapshot(), revision };
  }

  function saveIncoming(data) {
    if (!validateSnapshot(data)) {
      logCrash?.('notes:save 收到无效便签结构，已拒绝写入');
      return { ok: false, invalid: true, data: snapshot(), revision };
    }

    let incoming;
    try {
      incoming = cloneSnapshot(data.notes, data.trash);
    } catch (error) {
      logCrash?.('notes:save 无法复制数据，已拒绝写入: ' + error.message);
      return { ok: false, invalid: true, data: snapshot(), revision };
    }

    let next = incoming;
    let merged = false;
    if (data.revision !== revision) {
      const base = history.get(data.revision);
      if (!base) return { ok: false, conflict: true, data: snapshot(), revision };
      next = mergeSnapshots(base, snapshot(), incoming);
      merged = true;
    }

    const saved = commit(next.notes, next.trash);
    return saved ? { ok: true, merged, ...saved } : { ok: false, data: snapshot(), revision };
  }

  function noteById(id) {
    return notes.find((note) => note && note.id === id);
  }

  function current() {
    return { ...snapshot(), revision };
  }

  return { current, load, noteById, saveIncoming };
}

module.exports = {
  NOTES_SCHEMA_VERSION,
  createNotesStore,
  isValidNote,
  unwrapNotes,
  validateSnapshot,
};
