const path = require('path');

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const WINDOW_OVERFLOW = 4;

function createColorPicker({
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  screen,
  appDirectory,
  allWindows,
  logCrash,
  pathImpl = path,
} = {}) {
  if (!BrowserWindow || !desktopCapturer || !ipcMain || !screen || !appDirectory || !allWindows) {
    throw new TypeError('color picker dependencies are required');
  }

  let pickerWindow = null;
  let settleCurrent = null;
  let payload = null;

  function settle(result) {
    const done = settleCurrent;
    settleCurrent = null;
    if (done) done(result);
  }

  function virtualDesktop() {
    const bounds = screen.getAllDisplays().map((display) => display.bounds);
    const x = Math.min(...bounds.map((rect) => rect.x));
    const y = Math.min(...bounds.map((rect) => rect.y));
    return {
      x,
      y,
      width: Math.max(...bounds.map((rect) => rect.x + rect.width)) - x,
      height: Math.max(...bounds.map((rect) => rect.y + rect.height)) - y,
    };
  }

  async function captureScreens() {
    const results = await Promise.all(screen.getAllDisplays().map(async (display) => {
      const thumbnailSize = {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
      };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
      const source = sources.find((candidate) => String(candidate.display_id) === String(display.id));
      if (!source || source.thumbnail.isEmpty()) return null;
      return { dataUrl: source.thumbnail.toDataURL(), bounds: display.bounds };
    }));
    return results.filter(Boolean);
  }

  function waitUntilReady(window, timeoutMs) {
    return new Promise((resolve) => {
      const finish = (ready) => {
        clearTimeout(timer);
        ipcMain.removeListener('picker:ready', onReady);
        resolve(ready);
      };
      const onReady = (event) => {
        if (event.sender === window.webContents) finish(true);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      ipcMain.on('picker:ready', onReady);
    });
  }

  function restoreHidden(windows) {
    for (const window of windows) {
      if (!window.isDestroyed() && !window.isVisible()) window.showInactive();
    }
  }

  async function open(host) {
    if (pickerWindow) return { ok: true, hex: null };
    const hidden = allWindows().filter((window) => !window.isMinimized() && window.isVisible());

    try {
      for (const window of hidden) window.hide();
      const shots = await captureScreens();
      if (!shots.length) throw new Error('没有抓到任何屏幕图像');

      const desktop = virtualDesktop();
      payload = { shots, desktop };
      pickerWindow = new BrowserWindow({
        ...desktop,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        backgroundColor: '#000000',
        webPreferences: {
          preload: pathImpl.join(appDirectory, 'preload.js'),
          contextIsolation: true,
          sandbox: true,
        },
      });
      pickerWindow.setAlwaysOnTop(true, 'screen-saver');
      pickerWindow.on('closed', () => {
        pickerWindow = null;
        settle({ ok: true, hex: null });
      });

      const ready = waitUntilReady(pickerWindow, 5000);
      pickerWindow.loadFile(pathImpl.join(appDirectory, 'picker.html'));
      if (!(await ready)) throw new Error('取色窗未能就绪');
      pickerWindow.show();
      pickerWindow.setBounds({
        x: desktop.x,
        y: desktop.y,
        width: desktop.width + WINDOW_OVERFLOW,
        height: desktop.height + WINDOW_OVERFLOW,
      });
      pickerWindow.focus();
      restoreHidden(hidden);
      return await new Promise((resolve) => { settleCurrent = resolve; });
    } catch (error) {
      const message = String((error && error.message) || error);
      logCrash?.('屏幕取色失败: ' + (error && error.stack || error));
      return { ok: false, error: message };
    } finally {
      settle({ ok: true, hex: null });
      payload = null;
      const window = pickerWindow;
      if (window && !window.isDestroyed()) window.destroy();
      restoreHidden(hidden);
      if (host && !host.isDestroyed() && !host.isFocused()) host.focus();
    }
  }

  function load(sender) {
    if (!pickerWindow || sender !== pickerWindow.webContents) return null;
    const current = payload;
    payload = null;
    return current;
  }

  function done(sender, hex) {
    if (!pickerWindow || sender !== pickerWindow.webContents) return false;
    const value = String(hex);
    settle(HEX_COLOR.test(value)
      ? { ok: true, hex: value.toLowerCase() }
      : { ok: true, hex: null });
    if (!pickerWindow.isDestroyed()) pickerWindow.destroy();
    return true;
  }

  return { done, load, open };
}

module.exports = { createColorPicker };
