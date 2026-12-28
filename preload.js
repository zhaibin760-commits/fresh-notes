const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadNotes: () => ipcRenderer.invoke('notes:load'),
  saveNotes: (notes) => ipcRenderer.invoke('notes:save', notes),
  // 退出兜底：sendSync 阻塞到主进程真正落盘，覆盖不走关窗按钮的退出路径
  flushNotes: (notes) => ipcRenderer.sendSync('notes:flush', notes),
  // 导入/导出：主进程管文件对话框和读写，渲染端管数据校验和合并
  importNotes: () => ipcRenderer.invoke('notes:import'),
  exportNotes: (text) => ipcRenderer.invoke('notes:export', text),
  // 主题/外观设置：落到用户数据目录，清浏览器数据不会丢配置
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  // 渲染端异常转发到主进程 crash.log（否则界面白屏时日志里什么都没有）
  reportError: (msg) => ipcRenderer.send('app:error', msg),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  pin: (pinned) => ipcRenderer.send('win:pin', pinned),
  resize: (width, height) => ipcRenderer.send('win:resize', { width, height }),
  // 外观档位：'auto' | 'light' | 'dark'，由主进程落到 nativeTheme.themeSource
  setAppearance: (mode) => ipcRenderer.send('theme:appearance', mode),
  onRestored: (cb) => ipcRenderer.on('win:restored', () => cb()),
  // 拆出独立小窗：detached 标记随 notes 一起保存，这里只开关窗口
  detachCard: (id) => ipcRenderer.invoke('card:detach', id),
  closeDetached: (id) => ipcRenderer.invoke('card:detach-close', id),
  // 多窗口数据同步：其它窗口保存后收到最新全量数组 / 小窗关闭回流通知
  onNotesSync: (cb) => ipcRenderer.on('notes:sync', (_e, notes, revision) => cb(notes, revision)),
  onCardReturned: (cb) => ipcRenderer.on('card:returned', (_e, id, bounds) => cb(id, bounds)),
  onThemeSync: (cb) => ipcRenderer.on('theme:sync', (_e, settings) => cb(settings)),
  // 屏幕取色：主进程抓屏 + 开全屏取色窗，取色页自己领截图，选完把颜色回给按吸管那个窗口
  pickColor: () => ipcRenderer.invoke('picker:open'),
  pickerLoad: () => ipcRenderer.invoke('picker:load'),
  pickerReady: () => ipcRenderer.send('picker:ready'),
  pickerDone: (hex) => ipcRenderer.send('picker:done', hex),
});
