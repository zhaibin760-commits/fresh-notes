const fs = require('fs');
const path = require('path');

const DEFAULT_MAX_BYTES = 256 * 1024;

function createCrashLogger({ app, fsImpl = fs, pathImpl = path, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (!app) throw new TypeError('app is required');

  return function logCrash(message) {
    try {
      const file = pathImpl.join(app.getPath('userData'), 'crash.log');
      let header = '';
      try {
        if (fsImpl.statSync(file).size > maxBytes) {
          header = `\n…… 更早的日志已截断（单文件上限 ${maxBytes / 1024} KB）\n`;
          fsImpl.writeFileSync(file, '', 'utf8');
        }
      } catch {
        // The first log entry normally has no existing file.
      }
      fsImpl.appendFileSync(file, header + `[${new Date().toISOString()}] ${message}\n`, 'utf8');
    } catch {
      // Logging must never block startup or shutdown.
    }
  };
}

function installCrashHandlers({ app, processImpl = process, logCrash }) {
  processImpl.on('uncaughtException', (error) =>
    logCrash('uncaughtException: ' + (error && error.stack || error)));
  processImpl.on('unhandledRejection', (reason) =>
    logCrash('unhandledRejection: ' + (reason && reason.stack || reason)));
  app.on('child-process-gone', (_event, details) =>
    logCrash(`child-process-gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`));
}

module.exports = { createCrashLogger, installCrashHandlers };
