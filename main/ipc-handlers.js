const fs = require('fs');
const path = require('path');

const MAX_TRANSFER_BYTES = 32 * 1024 * 1024;

function registerIpcHandlers({
  ipcMain,
  BrowserWindow,
  dialog,
  nativeTheme,
  notesStore,
  settingsStore,
  windowManager,
  colorPicker,
  logCrash,
  fsImpl = fs,
  pathImpl = path,
  byteLength = Buffer.byteLength,
} = {}) {
  if (!ipcMain || !BrowserWindow || !dialog || !nativeTheme || !notesStore ||
      !settingsStore || !windowManager || !colorPicker) {
    throw new TypeError('IPC handler dependencies are required');
  }

  const senderWindow = (event) => BrowserWindow.fromWebContents(event.sender);

  ipcMain.handle('notes:load', () => notesStore.current());
  ipcMain.handle('notes:save', (event, data) => {
    const result = notesStore.saveIncoming(data);
    if (result.ok) windowManager.broadcast(event.sender, 'notes:sync', result.data, result.revision);
    return result;
  });
  ipcMain.on('notes:flush', (event, data) => {
    const result = notesStore.saveIncoming(data);
    if (result.ok) windowManager.broadcast(event.sender, 'notes:sync', result.data, result.revision);
    event.returnValue = !!result.ok;
  });

  ipcMain.handle('notes:import', async (event) => {
    const window = senderWindow(event);
    try {
      const result = await dialog.showOpenDialog(window, {
        title: '导入便签',
        filters: [{ name: 'JSON 文件', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
      const file = result.filePaths[0];
      if (fsImpl.statSync(file).size > MAX_TRANSFER_BYTES) {
        return { ok: false, error: '导入文件超过 32 MB，请先拆分或精简文件' };
      }
      return { ok: true, text: fsImpl.readFileSync(file, 'utf8'), fileName: pathImpl.basename(file) };
    } catch (error) {
      logCrash?.('导入便签失败: ' + (error && error.message || error));
      return { ok: false, error: String((error && error.message) || error) };
    }
  });

  ipcMain.handle('notes:export', async (event, text) => {
    const window = senderWindow(event);
    if (typeof text !== 'string') return { ok: false, error: '导出内容格式无效' };
    if (byteLength(text, 'utf8') > MAX_TRANSFER_BYTES) {
      return { ok: false, error: '导出内容超过 32 MB，请先精简便签' };
    }
    try {
      const result = await dialog.showSaveDialog(window, {
        title: '导出便签',
        defaultPath: `fresh-notes-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON 文件', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      fsImpl.writeFileSync(result.filePath, text, 'utf8');
      return { ok: true, filePath: result.filePath };
    } catch (error) {
      logCrash?.('导出便签失败: ' + (error && error.message || error));
      return { ok: false, error: String((error && error.message) || error) };
    }
  });

  ipcMain.handle('settings:load', () => settingsStore.load());
  ipcMain.handle('settings:save', (event, settings) => {
    const ok = settingsStore.save(settings);
    if (ok) windowManager.broadcast(event.sender, 'theme:sync', settings);
    return ok;
  });
  ipcMain.on('app:error', (_event, message) =>
    logCrash?.('renderer: ' + String(message).replace(/\s+/g, ' ').slice(0, 2000)));

  ipcMain.handle('card:detach', (_event, id) => {
    if (typeof id !== 'string' || !notesStore.noteById(id)) return false;
    return !!windowManager.createDetachedWindow(id);
  });
  ipcMain.handle('card:detach-close', (_event, id) => {
    if (typeof id === 'string') windowManager.closeDetached(id);
    return true;
  });

  ipcMain.on('theme:appearance', (_event, mode) => {
    nativeTheme.themeSource = mode === 'light' || mode === 'dark' ? mode : 'system';
  });
  ipcMain.on('win:minimize', (event) => {
    const window = senderWindow(event);
    if (window && !window.isDestroyed()) window.minimize();
  });
  ipcMain.on('win:close', (event) => {
    const window = senderWindow(event);
    if (window && !window.isDestroyed()) window.close();
  });
  ipcMain.on('win:pin', (event, pinned) => {
    const window = senderWindow(event);
    if (window && !window.isDestroyed()) window.setAlwaysOnTop(!!pinned);
  });
  ipcMain.on('win:resize', (event, size = {}) => {
    windowManager.resize(senderWindow(event), size.width, size.height);
  });

  ipcMain.handle('picker:open', (event) => colorPicker.open(senderWindow(event)));
  ipcMain.handle('picker:load', (event) => colorPicker.load(event.sender));
  ipcMain.on('picker:done', (event, hex) => colorPicker.done(event.sender, hex));
}

module.exports = { MAX_TRANSFER_BYTES, registerIpcHandlers };
