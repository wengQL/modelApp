import { ModelFormat } from '@/types';

/** 两个模型库的固定标识 */
export type LibraryKey = 'environment' | 'equipment';

export interface LibraryInfo {
  key: LibraryKey;
  /** 完整名称 */
  title: string;
  /** 面板上使用的短名称 */
  shortTitle: string;
  /** 当前库根目录（桌面端可重新选定） */
  root: string;
}

export interface LibraryModel {
  name: string;
  /** 相对库根目录的路径，使用 / 分隔 */
  path: string;
  extension: ModelFormat;
  size: number;
  modifiedAt: string;
  /** 可直接交给加载器的 URL */
  url: string;
}

export interface LibrarySnapshot {
  key: LibraryKey;
  root: string;
  items: LibraryModel[];
  /** 相对路径形式的文件夹列表（含空文件夹） */
  folders: string[];
  /** 已从库中移除、但硬盘文件仍在的模型 */
  hiddenItems: LibraryModel[];
}

export interface ImportResult {
  canceled: boolean;
  imported: Array<{ name: string; path: string }>;
  skipped: Array<{ name: string; reason: string }>;
}

export interface LibraryListPayload {
  libraries: LibraryInfo[];
  activeLibrary: LibraryKey;
  desktop: boolean;
  appVersion?: string;
  platform?: string;
}

export interface LibraryApi {
  /** 是否桌面端 */
  readonly isDesktop: boolean;
  listLibraries(): Promise<LibraryListPayload>;
  setActiveLibrary(key: LibraryKey): Promise<void>;
  /** 选定库目录；浏览器模式下不支持 */
  pickLibraryRoot(key: LibraryKey): Promise<{ canceled: boolean; libraries: LibraryInfo[] }>;
  scanLibrary(key: LibraryKey): Promise<LibrarySnapshot>;
  importModels(key: LibraryKey, targetDir?: string): Promise<ImportResult>;
  createFolder(key: LibraryKey, parentDir: string, folderName: string): Promise<{ path: string }>;
  /**
   * 从模型库列表中移除模型。
   * 仅隐藏，硬盘上的文件不会被删除。
   */
  removeFromLibrary(key: LibraryKey, relPath: string): Promise<void>;
  /** 恢复已从库中移除的模型（重新显示） */
  restoreToLibrary(key: LibraryKey, relPath: string): Promise<void>;
  revealInLibrary(key: LibraryKey, relPath?: string): Promise<void>;
  /** 桌面端：读取本地文件内容 */
  readLocalFile?(filePath: string): Promise<ArrayBuffer>;
  /** 桌面端：订阅菜单动作 */
  onMenuAction?(handler: (action: string) => void): () => void;

  // ---------------- 浏览器模式专有 ----------------

  /** 浏览器模式：管理员登录 */
  loginAdmin?(session: { username: string; password: string }): Promise<void>;
  /** 浏览器模式：通过文件选择框上传模型 */
  uploadModels?(
    key: LibraryKey,
    files: File[],
    targetDir: string
  ): Promise<ImportResult>;
}

/** 浏览器模式下的完整接口（含上传与登录） */
export interface WebLibraryApi extends LibraryApi {
  isDesktop: false;
  loginAdmin(session: { username: string; password: string }): Promise<void>;
  uploadModels(
    key: LibraryKey,
    files: File[],
    targetDir: string
  ): Promise<ImportResult>;
}

export const LIBRARY_DEFINITIONS: Array<{
  key: LibraryKey;
  title: string;
  shortTitle: string;
  description: string;
}> = [
  {
    key: 'environment',
    title: '永磁推进系统虚拟试验背景环境库',
    shortTitle: '背景环境库',
    description: '存放试验场地、厂房、背景环境等场景类模型',
  },
  {
    key: 'equipment',
    title: '永磁推进系统试验设备库',
    shortTitle: '试验设备库',
    description: '存放推进系统本体、试验台架、测控设备等装置类模型',
  },
];

export const SUPPORTED_MODEL_EXTENSIONS = [
  'glb',
  'gltf',
  'fbx',
  'obj',
  'stl',
  'step',
  'stp',
  'vis',
  'vsn',
] as const;
