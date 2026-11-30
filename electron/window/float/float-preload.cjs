const { contextBridge, ipcRenderer, webUtils } = require('electron');

let configChangedCallback = null;
let outfitChangedCallback = null;
let themeChangedCallback = null;
let petStateCallback = null;
let petCardCallback = null;
let viewportChangedCallback = null;

ipcRenderer.on('float-config-changed', (event, config) => {
  if (configChangedCallback) {
    configChangedCallback(config);
  }
});

ipcRenderer.on('outfit-changed', (event, data) => {
  if (outfitChangedCallback) {
    outfitChangedCallback(data);
  }
});

ipcRenderer.on('theme-changed', (event, data) => {
  if (themeChangedCallback) {
    themeChangedCallback(data);
  }
});

// AI 请求生命周期驱动的桌宠状态（thinking / speaking / happy / sad）
ipcRenderer.on('float:pet-state', (event, data) => {
  if (petStateCallback) {
    petStateCallback(data);
  }
});

// 可交互气泡卡片（剪贴板提示、待办提醒等）
ipcRenderer.on('float-pet-card', (event, data) => {
  if (petCardCallback) {
    petCardCallback(data);
  }
});

// 窗口在屏幕上的可视区域（位置/显示器变化时主进程低频推送）
ipcRenderer.on('float:viewport-changed', (event, viewport) => {
  if (viewportChangedCallback) {
    viewportChangedCallback(viewport);
  }
});

contextBridge.exposeInMainWorld('electronAPI', {
  dragStart: () => ipcRenderer.send('float-drag-start'),
  dragMove: () => ipcRenderer.send('float-drag-move'),
  dragEnd: () => ipcRenderer.send('float-drag-end'),
  showContextMenu: () => ipcRenderer.send('float-show-context-menu'),
  floatAction: (action) => ipcRenderer.send('float-window-action', action),
  getFloatConfig: () => ipcRenderer.invoke('get-float-config'),
  getFloatConfigWithIcons: () => ipcRenderer.invoke('get-float-config-with-icons'),
  setExpanded: (expanded) => ipcRenderer.send('float-expanded', expanded),
  onConfigChanged: (callback) => {
    configChangedCallback = callback;
  },
  getOutfit: () => ipcRenderer.invoke('float-get-outfit'),
  onOutfitChanged: (callback) => {
    outfitChangedCallback = callback;
  },
  getTheme: () => ipcRenderer.invoke('float-get-theme'),
  onThemeChanged: (callback) => {
    themeChangedCallback = callback;
  },
  onPetState: (callback) => {
    petStateCallback = callback;
  },
  onPetCard: (callback) => {
    petCardCallback = callback;
  },
  // 视口：初始化主动取一次，之后随位置/显示器变化被动更新
  getViewport: () => ipcRenderer.invoke('float:get-viewport'),
  onViewportChanged: (callback) => {
    viewportChangedCallback = callback;
  },
  // P2-3/P2-4 拖入文件：Electron 42 起必须用 webUtils.getPathForFile 取真实路径
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },
  shelfAdd: (paths) => ipcRenderer.invoke('float:shelf-add', paths),
  setDragOver: (active) => ipcRenderer.send('float:drag-over', Boolean(active)),
  // 指针命中上报：球体 / 可点气泡两个标志，决定窗口是否穿透
  setPointerHit: (state) => ipcRenderer.send('float:pointer-hit', {
    ball: Boolean(state && state.ball),
    bubble: Boolean(state && state.bubble),
  }),
  getGesturesEnabled: () => ipcRenderer.invoke('float:gestures-enabled'),
});
