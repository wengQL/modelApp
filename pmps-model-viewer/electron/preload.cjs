'use strict';

/**
 * 预加载脚本：通过 contextBridge 把主进程的模型库能力安全暴露给渲染进程。
 * 渲染进程只能访问 window.cadDesktop 上列出的方法，无法直接触碰 Node API。
 */

const { contextBridge, ipcRenderer } = require('electron');

const api = {
  /** 是否运行在桌面端 */
  isDesktop: true,

  /** 获取两个模型库的定义与当前根目录 */
  listLibraries: () => ipcRenderer.invoke('library:list'),

  /** 记录当前激活的库 */
  setActiveLibrary: (key) => ipcRenderer.invoke('library:setActive', key),

  /** 弹出目录选择对话框，设定某个库的根目录 */
  pickLibraryRoot: (key) => ipcRenderer.invoke('library:pickRoot', key),

  /** 扫描某个库，返回模型与文件夹列表 */
  scanLibrary: (key) => ipcRenderer.invoke('library:scan', key),

  /** 选择本地模型文件并复制入库 */
  importModels: (key, targetDir) =>
    ipcRenderer.invoke('library:import', key, targetDir || ''),

  /** 在库内新建文件夹 */
  createFolder: (key, parentDir, folderName) =>
    ipcRenderer.invoke('library:createFolder', key, parentDir || '', folderName),

  /** 从模型库列表中移除（仅隐藏，硬盘文件保留） */
  removeFromLibrary: (key, relPath) =>
    ipcRenderer.invoke('library:remove', key, relPath),

  /** 恢复已从库中移除的模型 */
  restoreToLibrary: (key, relPath) =>
    ipcRenderer.invoke('library:restore', key, relPath),

  /** 在系统文件管理器中定位 */
  revealInLibrary: (key, relPath) =>
    ipcRenderer.invoke('library:reveal', key, relPath || ''),

  /** 读取本地文件内容 */
  readLocalFile: (filePath) => ipcRenderer.invoke('model:readLocal', filePath),

  /** 监听主进程菜单动作，返回取消订阅函数 */
  onMenuAction: (handler) => {
    const listener = (_event, action) => handler(action);
    ipcRenderer.on('desktop:menu', listener);
    return () => ipcRenderer.removeListener('desktop:menu', listener);
  },
};

contextBridge.exposeInMainWorld('cadDesktop', api);
