const path = require('path');
const { detachedGeometry, onAnyDisplay, placeOnScreen } = require('./window-geometry');

const MAIN_MIN_WIDTH = 320;
const MAIN_MIN_HEIGHT = 360;
const DETACHED_MIN_WIDTH = 180;
const DETACHED_MIN_HEIGHT = 120;

function createWindowManager({
  BrowserWindow,
  screen,
  appDirectory,
  userDataPath,
  jsonStorage,
  noteById,
  windowEffects,
  pathImpl = path,
  warn = console.warn,
} = {}) {
  if (!BrowserWindow || !screen || !appDirectory || !userDataPath || !jsonStorage || !noteById) {
    throw new TypeError('window manager dependencies are required');
  }

  const boundsFile = pathImpl.join(userDataPath, 'window.json');
  const icon = pathImpl.join(appDirectory, 'icon.ico');
  const preload = pathImpl.join(appDirectory, 'preload.js');
  let mainWindow = null;
  const detachedWindows = new Map();

  function isAlive(window) {
    return !!window && !window.isDestroyed();
  }

  function allWindows() {
    return [
      ...(isAlive(mainWindow) ? [mainWindow] : []),
      ...[...detachedWindows.values()].filter(isAlive),
    ];
  }

  function broadcast(sender, channel, ...args) {
    for (const window of allWindows()) {
      if (window.webContents === sender) continue;
      try { window.webContents.send(channel, ...args); } catch { /* Window closed during iteration. */ }
    }
  }

  function nudgeAndShow(window) {
    windowEffects?.roundCorners(window);
    window.show();
    const [width, height] = window.getSize();
    window.setSize(width + 1, height);
    window.setSize(width, height);
  }

  function loadBounds() {
    try {
      const bounds = jsonStorage.read(boundsFile);
      if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return null;
      if (!onAnyDisplay(screen, bounds)) return null;
      return placeOnScreen(screen, bounds, MAIN_MIN_WIDTH, MAIN_MIN_HEIGHT);
    } catch {
      return null;
    }
  }

  function createDetachedWindow(id) {
    const existing = detachedWindows.get(id);
    if (isAlive(existing)) {
      existing.show();
      existing.focus();
      return existing;
    }

    const note = noteById(id);
    if (!note) return null;
    const window = new BrowserWindow({
      ...detachedGeometry(screen, note.bounds, DETACHED_MIN_WIDTH, DETACHED_MIN_HEIGHT),
      minWidth: DETACHED_MIN_WIDTH,
      minHeight: DETACHED_MIN_HEIGHT,
      frame: false,
      transparent: false,
      backgroundMaterial: 'mica',
      backgroundColor: '#00000000',
      thickFrame: false,
      show: false,
      icon,
      webPreferences: { preload, contextIsolation: true, sandbox: true },
    });

    detachedWindows.set(id, window);
    window.loadFile(pathImpl.join(appDirectory, 'index.html'), { query: { card: id } });
    window.once('ready-to-show', () => nudgeAndShow(window));

    let lastBounds = null;
    window.on('close', () => {
      try { lastBounds = window.getBounds(); } catch { /* Return without remembered geometry. */ }
    });
    window.on('closed', () => {
      detachedWindows.delete(id);
      for (const target of allWindows()) {
        try { target.webContents.send('card:returned', id, lastBounds); } catch { /* Already closing. */ }
      }
    });
    return window;
  }

  function createMainWindow() {
    const saved = loadBounds();
    mainWindow = new BrowserWindow({
      width: saved ? saved.width : 440,
      height: saved ? saved.height : 640,
      ...(saved ? { x: saved.x, y: saved.y } : null),
      minWidth: MAIN_MIN_WIDTH,
      minHeight: MAIN_MIN_HEIGHT,
      frame: false,
      icon,
      transparent: false,
      backgroundMaterial: 'mica',
      backgroundColor: '#00000000',
      thickFrame: false,
      show: false,
      webPreferences: { preload, contextIsolation: true, sandbox: true },
    });

    mainWindow.loadFile(pathImpl.join(appDirectory, 'index.html'));
    let boundsTimer = null;

    function saveBounds() {
      if (!isAlive(mainWindow) || mainWindow.isMinimized() || mainWindow.isMaximized()) return;
      try { jsonStorage.writeAtomic(boundsFile, mainWindow.getBounds()); }
      catch (error) { warn('窗口位置保存失败:', error.message); }
    }

    function saveBoundsSoon() {
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => { boundsTimer = null; saveBounds(); }, 400);
    }

    mainWindow.on('resized', saveBoundsSoon);
    mainWindow.on('moved', saveBoundsSoon);
    mainWindow.on('close', () => {
      if (!boundsTimer) return;
      clearTimeout(boundsTimer);
      boundsTimer = null;
      saveBounds();
    });
    mainWindow.on('restore', () => {
      if (isAlive(mainWindow)) mainWindow.webContents.send('win:restored');
    });
    mainWindow.once('ready-to-show', () => nudgeAndShow(mainWindow));
    mainWindow.on('closed', () => {
      mainWindow = null;
      for (const window of [...detachedWindows.values()]) {
        try { window.close(); } catch { /* Already closing. */ }
      }
    });
    return mainWindow;
  }

  function closeDetached(id) {
    const window = detachedWindows.get(id);
    if (isAlive(window)) window.close();
  }

  function focusExisting() {
    const windows = allWindows();
    if (!windows.length) return;
    for (const window of windows) if (window.isMinimized()) window.restore();
    windows[0].focus();
  }

  function resize(window, width, height) {
    if (!isAlive(window)) return;
    const nextWidth = Number(width);
    const nextHeight = Number(height);
    if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight)) return;
    const minimumWidth = window === mainWindow ? MAIN_MIN_WIDTH : DETACHED_MIN_WIDTH;
    const minimumHeight = window === mainWindow ? MAIN_MIN_HEIGHT : DETACHED_MIN_HEIGHT;
    window.setBounds({
      width: Math.max(minimumWidth, Math.round(nextWidth)),
      height: Math.max(minimumHeight, Math.round(nextHeight)),
    });
  }

  return {
    allWindows,
    broadcast,
    closeDetached,
    createDetachedWindow,
    createMainWindow,
    focusExisting,
    getMainWindow: () => mainWindow,
    resize,
  };
}

module.exports = {
  DETACHED_MIN_HEIGHT,
  DETACHED_MIN_WIDTH,
  MAIN_MIN_HEIGHT,
  MAIN_MIN_WIDTH,
  createWindowManager,
};
