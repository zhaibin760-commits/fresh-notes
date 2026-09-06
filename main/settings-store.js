const path = require('path');

function createSettingsStore({ userDataPath, jsonStorage, logCrash, pathImpl = path } = {}) {
  if (!userDataPath || !jsonStorage) throw new TypeError('userDataPath and jsonStorage are required');
  const file = pathImpl.join(userDataPath, 'settings.json');

  function load() {
    try {
      const data = jsonStorage.read(file);
      return data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length
        ? data
        : null;
    } catch {
      return null;
    }
  }

  function save(settings) {
    try {
      const value = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
      jsonStorage.writeAtomic(file, value);
      return true;
    } catch (error) {
      logCrash?.('设置保存失败: ' + error.message);
      return false;
    }
  }

  return { load, save };
}

module.exports = { createSettingsStore };
