const CORNER_PREFERENCE_ATTRIBUTE = 33;
const ROUND_CORNER_PREFERENCE = 2;

function createWindowEffects({ koffi, warn = console.warn } = {}) {
  if (!koffi) throw new TypeError('koffi is required');
  let setWindowAttribute = null;

  function roundCorners(window) {
    try {
      if (!setWindowAttribute) {
        setWindowAttribute = koffi.load('dwmapi.dll')
          .func('__stdcall', 'DwmSetWindowAttribute', 'long', ['uintptr', 'uint32', 'void *', 'uint32']);
      }
      const handle = window.getNativeWindowHandle().readBigUInt64LE(0);
      const value = koffi.as(new Uint32Array([ROUND_CORNER_PREFERENCE]).buffer, 'void *');
      const result = setWindowAttribute(handle, CORNER_PREFERENCE_ATTRIBUTE, value, 4);
      if (result !== 0) warn(`[dwm] 圆角设置失败: 0x${(result >>> 0).toString(16)}`);
    } catch (error) {
      // Rounded corners are cosmetic and must not prevent a window from opening.
      warn('[dwm] 圆角接口不可用:', error.message);
    }
  }

  return { roundCorners };
}

module.exports = { createWindowEffects };
