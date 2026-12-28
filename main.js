const { app, BrowserWindow, ipcMain, screen, nativeTheme, desktopCapturer, dialog, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const koffi = require('koffi');
const { createColorPicker } = require('./main/color-picker');
const { createCrashLogger, installCrashHandlers } = require('./main/crash-logger');
const { registerIpcHandlers } = require('./main/ipc-handlers');
const { createJsonStorage } = require('./main/json-storage');
const { createNotesStore } = require('./main/notes-store');
const { createWindowEffects } = require('./main/native-window');
const { createSettingsStore } = require('./main/settings-store');
const { createWindowManager } = require('./main/window-manager');

// Chromium otherwise treats local ES module imports as cross-origin requests.
app.commandLine.appendSwitch('allow-file-access-from-files');

const logCrash = createCrashLogger({ app });
installCrashHandlers({ app, logCrash });

const allowedNavigation = new Set([
  pathToFileURL(path.join(__dirname, 'index.html')).href,
  pathToFileURL(path.join(__dirname, 'picker.html')).href,
]);

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, target) => {
    let allowed = false;
    try {
      const url = new URL(target);
      url.search = '';
      url.hash = '';
      allowed = allowedNavigation.has(url.href);
    } catch {
      // Invalid navigation targets are denied.
    }
    if (!allowed) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    logCrash('已拒绝新开窗口: ' + String(url).replace(/\s+/g, ' ').slice(0, 200));
    return { action: 'deny' };
  });
  contents.on('context-menu', (_event, params) => {
    const hasSelection = !!params.selectionText;
    if (!params.isEditable && !hasSelection) return;
    const template = [];
    if (params.isEditable) {
      template.push({ role: 'undo', label: '撤销', enabled: params.editFlags.canUndo });
      template.push({ role: 'redo', label: '重做', enabled: params.editFlags.canRedo });
      template.push({ type: 'separator' });
      template.push({ role: 'cut', label: '剪切', enabled: params.editFlags.canCut });
    }
    if (hasSelection || params.isEditable) {
      template.push({ role: 'copy', label: '复制', enabled: params.editFlags.canCopy });
    }
    if (params.isEditable) {
      template.push({ role: 'paste', label: '粘贴', enabled: params.editFlags.canPaste });
      template.push({ type: 'separator' });
      template.push({ role: 'selectAll', label: '全选', enabled: params.editFlags.canSelectAll });
    }
    const win = BrowserWindow.fromWebContents(contents);
    if (template.length && win && !win.isDestroyed()) {
      Menu.buildFromTemplate(template).popup({ window: win });
    }
  });
});

let windowManager = null;
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => windowManager?.focusExisting());

  app.whenReady().then(async () => {
    const mergeModule = await import(pathToFileURL(path.join(__dirname, 'r', 'sync-merge.js')).href);
    const userDataPath = app.getPath('userData');
    const jsonStorage = createJsonStorage();
    const notesStore = createNotesStore({
      userDataPath,
      jsonStorage,
      mergeSnapshots: mergeModule.mergeSnapshots,
      logCrash,
    });
    const settingsStore = createSettingsStore({ userDataPath, jsonStorage, logCrash });
    notesStore.load();

    windowManager = createWindowManager({
      BrowserWindow,
      screen,
      appDirectory: __dirname,
      userDataPath,
      jsonStorage,
      noteById: notesStore.noteById,
      windowEffects: createWindowEffects({ koffi }),
    });
    const colorPicker = createColorPicker({
      BrowserWindow,
      desktopCapturer,
      ipcMain,
      screen,
      appDirectory: __dirname,
      allWindows: windowManager.allWindows,
      logCrash,
    });

    registerIpcHandlers({
      ipcMain,
      BrowserWindow,
      dialog,
      nativeTheme,
      notesStore,
      settingsStore,
      windowManager,
      colorPicker,
      logCrash,
      fsImpl: fs,
      pathImpl: path,
    });
    windowManager.createMainWindow();
  }).catch((error) => {
    logCrash('启动失败: ' + (error && error.stack || error));
    app.quit();
  });

  app.on('window-all-closed', () => app.quit());
}
