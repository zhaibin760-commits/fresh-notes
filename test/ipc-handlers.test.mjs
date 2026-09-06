import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MAX_TRANSFER_BYTES, registerIpcHandlers } = require('../main/ipc-handlers.js');

function createIpc() {
  const handlers = new Map();
  const listeners = new Map();
  return {
    handlers,
    listeners,
    handle(channel, callback) { handlers.set(channel, callback); },
    on(channel, callback) { listeners.set(channel, callback); },
  };
}

function setup(overrides = {}) {
  const ipcMain = createIpc();
  const senderWindow = {
    destroyed: false,
    minimizeCalls: 0,
    closeCalls: 0,
    isDestroyed() { return this.destroyed; },
    minimize() { this.minimizeCalls++; },
    close() { this.closeCalls++; },
    setAlwaysOnTop(value) { this.pinned = value; },
  };
  const broadcasts = [];
  const notesStore = {
    current: () => ({ notes: [], trash: [], revision: 0 }),
    saveIncoming: () => ({ ok: true, data: { notes: [], trash: [] }, revision: 1 }),
    noteById: (id) => id === 'known',
  };
  const windowManager = {
    broadcast: (...args) => broadcasts.push(args),
    createDetachedWindow: () => ({}),
    closeDetached(id) { this.closedId = id; },
    resize(...args) { this.resized = args; },
  };
  const settingsStore = { load: () => null, save: () => true };
  const colorPicker = { open: async () => ({ ok: true, hex: null }), load: () => null, done: () => true };
  const nativeTheme = { themeSource: 'system' };
  const dialog = {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: async () => ({ canceled: true }),
  };
  const BrowserWindow = { fromWebContents: () => senderWindow };

  registerIpcHandlers({
    ipcMain,
    BrowserWindow,
    dialog,
    nativeTheme,
    notesStore,
    settingsStore,
    windowManager,
    colorPicker,
    fsImpl: { statSync: () => ({ size: 0 }), readFileSync: () => '', writeFileSync() {} },
    ...overrides,
  });
  return { ipcMain, senderWindow, broadcasts, notesStore, windowManager, nativeTheme };
}

test('notes save and synchronous flush broadcast only successful snapshots', async () => {
  const { ipcMain, broadcasts } = setup();
  const sender = {};
  const saved = await ipcMain.handlers.get('notes:save')({ sender }, {});
  const flushEvent = { sender, returnValue: null };
  ipcMain.listeners.get('notes:flush')(flushEvent, {});

  assert.equal(saved.ok, true);
  assert.equal(flushEvent.returnValue, true);
  assert.equal(broadcasts.length, 2);
  assert.equal(broadcasts[0][1], 'notes:sync');
});

test('window commands target the BrowserWindow that sent the IPC message', () => {
  const { ipcMain, senderWindow, windowManager } = setup();
  const event = { sender: {} };
  ipcMain.listeners.get('win:minimize')(event);
  ipcMain.listeners.get('win:pin')(event, 1);
  ipcMain.listeners.get('win:resize')(event, { width: 500, height: 400 });
  ipcMain.listeners.get('win:close')(event);

  assert.equal(senderWindow.minimizeCalls, 1);
  assert.equal(senderWindow.pinned, true);
  assert.deepEqual(windowManager.resized, [senderWindow, 500, 400]);
  assert.equal(senderWindow.closeCalls, 1);
});

test('theme appearance accepts known values and normalizes everything else', () => {
  const { ipcMain, nativeTheme } = setup();
  ipcMain.listeners.get('theme:appearance')({}, 'dark');
  assert.equal(nativeTheme.themeSource, 'dark');
  ipcMain.listeners.get('theme:appearance')({}, 'invalid');
  assert.equal(nativeTheme.themeSource, 'system');
});

test('import refuses oversized files before reading them', async () => {
  let read = false;
  const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: ['large.json'] }) };
  const fsImpl = {
    statSync: () => ({ size: MAX_TRANSFER_BYTES + 1 }),
    readFileSync: () => { read = true; return ''; },
    writeFileSync() {},
  };
  const { ipcMain } = setup({ dialog, fsImpl });

  const result = await ipcMain.handlers.get('notes:import')({ sender: {} });

  assert.equal(result.ok, false);
  assert.match(result.error, /32 MB/);
  assert.equal(read, false);
});

test('export rejects non-string and oversized payloads before opening a dialog', async () => {
  let opened = 0;
  const dialog = {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: async () => { opened++; return { canceled: true }; },
  };
  const { ipcMain } = setup({ dialog, byteLength: () => MAX_TRANSFER_BYTES + 1 });
  const handler = ipcMain.handlers.get('notes:export');

  assert.equal((await handler({ sender: {} }, null)).ok, false);
  assert.equal((await handler({ sender: {} }, 'large')).ok, false);
  assert.equal(opened, 0);
});

test('detach rejects unknown note ids and accepts known ids', async () => {
  const { ipcMain } = setup();
  const handler = ipcMain.handlers.get('card:detach');
  assert.equal(await handler({}, 'missing'), false);
  assert.equal(await handler({}, 'known'), true);
});
