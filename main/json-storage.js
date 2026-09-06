const fs = require('fs');
const path = require('path');

function createJsonStorage({ fsImpl = fs, pathImpl = path, warn = console.warn } = {}) {
  function writeAtomic(file, data) {
    const text = JSON.stringify(data, null, 2);
    try {
      if (fsImpl.readFileSync(file, 'utf8') === text) return false;
    } catch {
      // A missing or unreadable destination is handled by the write below.
    }

    fsImpl.mkdirSync(pathImpl.dirname(file), { recursive: true });
    const temporary = file + '.tmp';
    fsImpl.writeFileSync(temporary, text, 'utf8');

    try {
      if (fsImpl.existsSync(file)) fsImpl.copyFileSync(file, file + '.bak');
    } catch (error) {
      warn('留档上一版失败（不影响本次保存）:', error.message);
    }

    try {
      fsImpl.renameSync(temporary, file);
    } catch (error) {
      try { fsImpl.unlinkSync(temporary); } catch { /* Best-effort cleanup. */ }
      throw error;
    }
    return true;
  }

  function read(file) {
    return JSON.parse(fsImpl.readFileSync(file, 'utf8'));
  }

  return { read, writeAtomic };
}

module.exports = { createJsonStorage };
