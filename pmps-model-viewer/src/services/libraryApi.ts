import { LibraryApi } from '@/types/library';
import { createWebLibraryApi } from './webLibraryApi';

/**
 * 统一模型库服务入口。
 *
 * - 桌面端（Electron）：window.cadDesktop 由 preload 通过 contextBridge 注入，走 IPC。
 * - 浏览器：回退到 HTTP 实现。
 */

interface CadDesktopBridge {
  isDesktop: true;
  listLibraries: LibraryApi['listLibraries'];
  setActiveLibrary: LibraryApi['setActiveLibrary'];
  pickLibraryRoot: LibraryApi['pickLibraryRoot'];
  scanLibrary: LibraryApi['scanLibrary'];
  importModels: LibraryApi['importModels'];
  createFolder: LibraryApi['createFolder'];
  removeFromLibrary: LibraryApi['removeFromLibrary'];
  restoreToLibrary: LibraryApi['restoreToLibrary'];
  revealInLibrary: LibraryApi['revealInLibrary'];
  readLocalFile: NonNullable<LibraryApi['readLocalFile']>;
  onMenuAction: NonNullable<LibraryApi['onMenuAction']>;
}

declare global {
  interface Window {
    cadDesktop?: CadDesktopBridge;
  }
}

function createDesktopLibraryApi(bridge: CadDesktopBridge): LibraryApi {
  return {
    isDesktop: true,
    listLibraries: () => bridge.listLibraries(),
    setActiveLibrary: (key) => bridge.setActiveLibrary(key),
    pickLibraryRoot: (key) => bridge.pickLibraryRoot(key),
    scanLibrary: (key) => bridge.scanLibrary(key),
    importModels: (key, targetDir) => bridge.importModels(key, targetDir),
    createFolder: (key, parentDir, folderName) =>
      bridge.createFolder(key, parentDir, folderName),
    removeFromLibrary: (key, relPath) => bridge.removeFromLibrary(key, relPath),
    restoreToLibrary: (key, relPath) => bridge.restoreToLibrary(key, relPath),
    revealInLibrary: (key, relPath) => bridge.revealInLibrary(key, relPath),
    readLocalFile: (filePath) => bridge.readLocalFile(filePath),
    onMenuAction: (handler) => bridge.onMenuAction(handler),
  };
}

let cached: LibraryApi | null = null;

export function getLibraryApi(): LibraryApi {
  if (cached) {
    return cached;
  }

  if (typeof window !== 'undefined' && window.cadDesktop) {
    cached = createDesktopLibraryApi(window.cadDesktop);
  } else {
    cached = createWebLibraryApi();
  }
  return cached;
}

export const isDesktopRuntime = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.cadDesktop);

export {
  clearAdminSession,
  getStoredAdminSession,
  storeAdminSession,
} from './webLibraryApi';
export type { AdminSession } from './webLibraryApi';
