'use strict';

/**
 * 永磁推进系统三维模型浏览器 —— Electron 主进程
 *
 * 职责：
 *  1. 注册两个自定义协议：
 *      - appbundle://  提供前端构建产物（dist）
 *      - cadmodel://   流式读取两个模型库目录下的本地模型文件
 *  2. 管理两个模型库（背景环境库 / 试验设备库）的根目录选定、扫描、导入、删除
 *  3. 把能力通过 IPC 暴露给渲染进程（preload 中做 contextBridge 隔离）
 */

const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  protocol,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { Readable } = require('node:stream');

// ---------------------------------------------------------------------------
// 自定义协议必须在 app ready 之前注册为特权协议
// ---------------------------------------------------------------------------
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'appbundle',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
  {
    scheme: 'cadmodel',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

// 允许在无独显 / 驱动受限的机器上回退到软件 WebGL
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// 目标机器可能没有可用 GPU（虚拟机、远程桌面、老核显）：
// 允许退回 SwiftShader 软件渲染，保证三维视口一定能出图
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------
const DIST_DIR = path.join(__dirname, '..', 'dist');
const DEV_SERVER_URL = process.env.CAD_DESKTOP_URL || '';

const MODEL_EXTENSIONS = new Set([
  '.glb',
  '.gltf',
  '.fbx',
  '.obj',
  '.stl',
  '.step',
  '.stp',
  '.vis',
  '.vsn',
]);

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.hdr', 'application/octet-stream'],
  ['.exr', 'application/octet-stream'],
]);

/** 两个模型库的定义（key 与前端保持一致） */
const LIBRARY_DEFS = [
  {
    key: 'environment',
    title: '永磁推进系统虚拟试验背景环境库',
    shortTitle: '背景环境库',
  },
  {
    key: 'equipment',
    title: '永磁推进系统试验设备库',
    shortTitle: '试验设备库',
  },
];

const LIBRARY_KEYS = new Set(LIBRARY_DEFS.map((d) => d.key));

// ---------------------------------------------------------------------------
// 配置持久化
// ---------------------------------------------------------------------------
/**
 * 数据目录。绿色版（portable / 解包目录 / AppImage）下把配置和默认模型库放在程序旁边，
 * 这样整个文件夹拷到别的电脑、换盘符都能直接用，不依赖 %APPDATA% 或 ~/.config。
 */
function getDataDir() {
  if (process.env.CAD_DATA_DIR) {
    return path.resolve(process.env.CAD_DATA_DIR);
  }

  // electron-builder 的 portable 目标会把程序解到临时目录运行，
  // PORTABLE_EXECUTABLE_DIR 指向用户实际放置 exe 的位置
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    return path.join(portableDir, 'pmps-data');
  }

  // Linux AppImage 同理：运行时挂载在 /tmp/.mount_xxx，
  // APPIMAGE 指向用户实际放置 .AppImage 文件的位置
  const appImage = process.env.APPIMAGE;
  if (appImage) {
    const imageDir = path.dirname(path.resolve(appImage));
    const candidate = path.join(imageDir, 'pmps-data');
    try {
      fs.mkdirSync(candidate, { recursive: true });
      fs.accessSync(candidate, fs.constants.W_OK);
      return candidate;
    } catch {
      // 存放目录不可写（例如放在只读挂载点）→ 回退到用户数据目录
    }
  }

  if (app.isPackaged) {
    const exeDir = path.dirname(app.getPath('exe'));
    const candidate = path.join(exeDir, 'pmps-data');
    try {
      fs.mkdirSync(candidate, { recursive: true });
      fs.accessSync(candidate, fs.constants.W_OK);
      return candidate;
    } catch {
      // 程序目录不可写（例如装在 Program Files / /opt）→ 回退到用户数据目录
    }
  }

  return app.getPath('userData');
}

function getConfigPath() {
  return (
    process.env.CAD_LIBRARY_CONFIG ||
    path.join(getDataDir(), 'library-config.json')
  );
}

function getDefaultRoot(key) {
  return path.join(getDataDir(), 'model-libraries', key);
}

/**
 * 绿色版被整体拷到别的机器/盘符后，配置里记录的绝对路径会失效。
 * 若旧根目录位于旧数据目录内，则按相对位置重映射到新的数据目录。
 */
function remapRoot(savedRoot, rawDataDir) {
  if (!rawDataDir) {
    return savedRoot;
  }
  const current = path.resolve(getDataDir());
  const previous = path.resolve(String(rawDataDir));
  if (current === previous) {
    return savedRoot;
  }
  const rel = path.relative(previous, path.resolve(savedRoot));
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return savedRoot;
  }
  return path.join(current, rel);
}

function readConfig() {
  const configPath = getConfigPath();
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    raw = {};
  }

  const libraries = {};
  for (const def of LIBRARY_DEFS) {
    const saved = (raw.libraries && raw.libraries[def.key]) || {};
    const root =
      typeof saved.root === 'string' && saved.root.trim()
        ? remapRoot(saved.root, raw.dataDir)
        : getDefaultRoot(def.key);
    libraries[def.key] = {
      root: path.normalize(root),
      // 已从模型库列表中移除（仅隐藏，硬盘文件保留）的相对路径
      hidden: normalizeHiddenList(saved.hidden),
    };
  }

  return {
    libraries,
    activeLibrary:
      LIBRARY_KEYS.has(raw.activeLibrary) ? raw.activeLibrary : 'equipment',
    window: raw.window || null,
    dataDir: getDataDir(),
  };
}

function writeConfig(config) {
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
}

let config = null;

function ensureConfig() {
  if (!config) {
    config = readConfig();
  }
  return config;
}

// ---------------------------------------------------------------------------
// 路径安全：任何相对路径都必须落在所属库根目录内
// ---------------------------------------------------------------------------
function normalizeRelPath(value) {
  const decoded = String(value || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const normalized = path.posix.normalize(decoded);
  if (normalized === '.' || normalized === '..') {
    return '';
  }
  if (normalized.startsWith('../')) {
    return '';
  }
  return normalized;
}

function resolveInLibrary(key, relPath) {
  const cfg = ensureConfig();
  const entry = cfg.libraries[key];
  if (!entry) {
    return null;
  }

  const root = path.resolve(entry.root);
  const clean = normalizeRelPath(relPath);
  const absolute = path.resolve(root, clean);
  const rel = path.relative(root, absolute);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (!inside) {
    return null;
  }
  return { root, clean, absolute };
}

/**
 * 规范化「已从库中移除」的路径列表：去空、去重、统一分隔符。
 * 这些路径只是不再显示，硬盘上的文件保持原样。
 */
function normalizeHiddenList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const result = [];
  const seen = new Set();
  for (const item of value) {
    const clean = normalizeRelPath(item);
    if (!clean || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

function getHiddenSet(key) {
  const cfg = ensureConfig();
  const entry = cfg.libraries[key];
  if (!entry) {
    return new Set();
  }
  if (!Array.isArray(entry.hidden)) {
    entry.hidden = [];
  }
  return new Set(entry.hidden);
}

function isSupportedModel(fileName) {
  return MODEL_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

// ---------------------------------------------------------------------------
// 模型库扫描
// ---------------------------------------------------------------------------
async function scanLibrary(key) {
  const cfg = ensureConfig();
  const entry = cfg.libraries[key];
  const root = path.resolve(entry.root);
  await fsp.mkdir(root, { recursive: true });

  const hidden = getHiddenSet(key);
  const items = [];
  const folders = [];
  const hiddenItems = [];
  let rootReadable = true;

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      if (dir === root) {
        rootReadable = false;
      }
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const absolute = path.join(dir, entry.name);
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        folders.push(relPath);
        await walk(absolute, relPath);
        continue;
      }

      if (!entry.isFile() || !isSupportedModel(entry.name)) {
        continue;
      }

      let info;
      try {
        info = await fsp.stat(absolute);
      } catch {
        continue;
      }

      const model = {
        name: entry.name,
        path: relPath,
        extension: path.extname(entry.name).slice(1).toLowerCase(),
        size: info.size,
        modifiedAt: info.mtime.toISOString(),
        url: buildModelUrl(key, relPath),
      };

      // 已从库中移除的模型只放进 hiddenItems，供「恢复」使用；不进入正常列表
      if (hidden.has(relPath)) {
        hiddenItems.push(model);
        continue;
      }

      items.push(model);
    }
  }

  await walk(root, '');
  // 清理已不存在于硬盘的隐藏记录，避免配置无限增长。
  // 仅在根目录可读时才清理，否则一次读取失败会把隐藏列表整个清空。
  if (rootReadable) {
    const existing = new Set(hiddenItems.map((item) => item.path));
    const pruned = entry.hidden.filter((relPath) => existing.has(relPath));
    if (pruned.length !== entry.hidden.length) {
      entry.hidden = pruned;
      writeConfig(cfg);
    }
  }
  return { key, root, items, folders, hiddenItems };
}

function buildModelUrl(key, relPath) {
  const encoded = relPath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `cadmodel://model/${key}/${encoded}`;
}

function getLibraryInfos() {
  const cfg = ensureConfig();
  return LIBRARY_DEFS.map((def) => ({
    key: def.key,
    title: def.title,
    shortTitle: def.shortTitle,
    root: cfg.libraries[def.key].root,
  }));
}

// ---------------------------------------------------------------------------
// 自定义协议处理
// ---------------------------------------------------------------------------
async function respondWithFile(absolutePath, { headOnly = false } = {}) {
  const headers = new Headers();
  const ext = path.extname(absolutePath).toLowerCase();
  headers.set(
    'Content-Type',
    MIME_TYPES.get(ext) || 'application/octet-stream'
  );
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Cache-Control', 'no-store');

  let stat;
  try {
    stat = await fsp.stat(absolutePath);
  } catch {
    return new Response('Not Found', { status: 404, headers });
  }
  if (!stat.isFile()) {
    return new Response('Not Found', { status: 404, headers });
  }

  headers.set('Content-Length', String(stat.size));
  headers.set('Accept-Ranges', 'bytes');

  if (headOnly) {
    return new Response(null, { status: 200, headers });
  }

  // 用文件流直出，避免大模型（数百 MB）整体读入主进程内存
  const nodeStream = fs.createReadStream(absolutePath);
  return new Response(Readable.toWeb(nodeStream), { status: 200, headers });
}

function registerProtocols() {
  // 前端构建产物
  protocol.handle('appbundle', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname || '/');
    if (rel === '/' || rel === '') {
      rel = '/index.html';
    }
    const normalized = path.posix.normalize(rel).replace(/^\/+/, '');
    if (normalized.startsWith('..')) {
      return new Response('Forbidden', { status: 403 });
    }
    const absolute = path.join(DIST_DIR, normalized);
    if (!absolute.startsWith(DIST_DIR)) {
      return new Response('Forbidden', { status: 403 });
    }
    return respondWithFile(absolute, { headOnly: request.method === 'HEAD' });
  });

  // 模型库文件：cadmodel://model/<libraryKey>/<相对路径>
  protocol.handle('cadmodel', async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }

    const url = new URL(request.url);
    const segments = (url.pathname || '')
      .split('/')
      .filter(Boolean)
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      });

    const key = segments.shift();
    if (!key || !LIBRARY_KEYS.has(key)) {
      return new Response('Unknown library', { status: 404 });
    }

    const relPath = segments.join('/');
    const resolved = resolveInLibrary(key, relPath);
    if (!resolved || !resolved.clean) {
      return new Response('Forbidden', { status: 403 });
    }
    return respondWithFile(resolved.absolute, {
      headOnly: request.method === 'HEAD',
    });
  });
}

// ---------------------------------------------------------------------------
// IPC：模型库管理
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle('library:list', async () => ({
    libraries: getLibraryInfos(),
    activeLibrary: ensureConfig().activeLibrary,
    desktop: true,
    appVersion: app.getVersion(),
    platform: process.platform,
  }));

  ipcMain.handle('library:setActive', async (_event, key) => {
    if (LIBRARY_KEYS.has(key)) {
      ensureConfig().activeLibrary = key;
      writeConfig(config);
    }
    return { ok: true, activeLibrary: ensureConfig().activeLibrary };
  });

  // 选定库目录
  ipcMain.handle('library:pickRoot', async (event, key) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const cfg = ensureConfig();
    const def = LIBRARY_DEFS.find((d) => d.key === key);
    const window = BrowserWindow.fromWebContents(event.sender);

    const result = await dialog.showOpenDialog(window, {
      title: `选定「${def.title}」目录`,
      defaultPath: cfg.libraries[key].root,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '选定此目录',
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, libraries: getLibraryInfos() };
    }

    const nextRoot = path.normalize(result.filePaths[0]);
    if (nextRoot !== cfg.libraries[key].root) {
      cfg.libraries[key].root = nextRoot;
      // 隐藏列表按相对路径记录，换了根目录后不再适用，清空避免误隐藏新目录里的同名文件
      cfg.libraries[key].hidden = [];
    }
    writeConfig(cfg);
    return { canceled: false, libraries: getLibraryInfos(), root: cfg.libraries[key].root };
  });

  // 扫描模型
  ipcMain.handle('library:scan', async (_event, key) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    return scanLibrary(key);
  });

  // 导入模型（从本地选择文件并复制入库）
  ipcMain.handle('library:import', async (event, key, targetDir) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const def = LIBRARY_DEFS.find((d) => d.key === key);
    const cfg = ensureConfig();
    const window = BrowserWindow.fromWebContents(event.sender);

    const result = await dialog.showOpenDialog(window, {
      title: `导入模型到「${def.shortTitle}」`,
      properties: ['openFile', 'multiSelections'],
      buttonLabel: '导入',
      filters: [
        {
          name: '三维模型',
          extensions: [
            'glb',
            'gltf',
            'fbx',
            'obj',
            'stl',
            'step',
            'stp',
            'vis',
            'vsn',
          ],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, imported: [], skipped: [] };
    }

    const dirRel = normalizeRelPath(targetDir || '');
    const resolvedDir = resolveInLibrary(key, dirRel);
    if (!resolvedDir) {
      throw new Error('目标目录非法');
    }
    await fsp.mkdir(resolvedDir.absolute, { recursive: true });

    const imported = [];
    const skipped = [];
    let configDirty = false;

    for (const sourcePath of result.filePaths) {
      const baseName = path.basename(sourcePath);
      if (!isSupportedModel(baseName)) {
        skipped.push({ name: baseName, reason: '不支持的格式' });
        continue;
      }

      let finalName = baseName;
      let attempt = 0;
      // 同名文件不覆盖，自动追加序号
      while (attempt < 500) {
        const candidate = path.join(resolvedDir.absolute, finalName);
        try {
          await fsp.access(candidate);
          attempt += 1;
          const ext = path.extname(baseName);
          const stem = baseName.slice(0, baseName.length - ext.length);
          finalName = `${stem} (${attempt})${ext}`;
        } catch {
          break;
        }
      }

      const targetPath = path.join(resolvedDir.absolute, finalName);
      try {
        await fsp.copyFile(sourcePath, targetPath);
        const importedRel = dirRel ? `${dirRel}/${finalName}` : finalName;
        imported.push({
          name: finalName,
          path: importedRel,
        });
        // 若该路径此前被移出库列表，导入后自动恢复显示
        if (Array.isArray(cfg.libraries[key].hidden)) {
          const next = cfg.libraries[key].hidden.filter(
            (item) => item !== importedRel
          );
          if (next.length !== cfg.libraries[key].hidden.length) {
            cfg.libraries[key].hidden = next;
            configDirty = true;
          }
        }
      } catch (error) {
        skipped.push({
          name: baseName,
          reason: error instanceof Error ? error.message : '复制失败',
        });
      }
    }

    if (configDirty) {
      writeConfig(cfg);
    }
    return { canceled: false, imported, skipped };
  });

  // 新建子文件夹
  ipcMain.handle('library:createFolder', async (_event, key, parentDir, folderName) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const name = String(folderName || '').trim();
    if (!name || /[\\/:*?"<>|]/.test(name)) {
      throw new Error('文件夹名称非法');
    }

    const parentRel = normalizeRelPath(parentDir || '');
    const relPath = parentRel ? `${parentRel}/${name}` : name;
    const resolved = resolveInLibrary(key, relPath);
    if (!resolved || !resolved.clean) {
      throw new Error('目标目录非法');
    }

    await fsp.mkdir(resolved.absolute, { recursive: true });
    return { ok: true, path: resolved.clean };
  });

  // 从模型库中移除（仅隐藏，硬盘文件保留）
  ipcMain.handle('library:remove', async (_event, key, relPath) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const resolved = resolveInLibrary(key, relPath);
    if (!resolved || !resolved.clean) {
      throw new Error('路径非法');
    }
    if (!isSupportedModel(resolved.absolute)) {
      throw new Error('不支持该文件类型');
    }

    // 确认文件确实存在，避免把不存在的路径写进隐藏列表
    let info;
    try {
      info = await fsp.stat(resolved.absolute);
    } catch {
      throw new Error('文件不存在');
    }
    if (!info.isFile()) {
      throw new Error('只能移除文件');
    }

    const cfg = ensureConfig();
    const entry = cfg.libraries[key];
    if (!Array.isArray(entry.hidden)) {
      entry.hidden = [];
    }
    if (!entry.hidden.includes(resolved.clean)) {
      entry.hidden.push(resolved.clean);
      writeConfig(cfg);
    }
    // 注意：这里绝不调用 unlink，硬盘上的模型文件保持原样
    return { ok: true, path: resolved.clean };
  });

  // 恢复已从库中移除的模型（重新显示）
  ipcMain.handle('library:restore', async (_event, key, relPath) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const resolved = resolveInLibrary(key, relPath);
    if (!resolved || !resolved.clean) {
      throw new Error('路径非法');
    }

    const cfg = ensureConfig();
    const entry = cfg.libraries[key];
    if (!Array.isArray(entry.hidden)) {
      entry.hidden = [];
    }
    const next = entry.hidden.filter((item) => item !== resolved.clean);
    if (next.length !== entry.hidden.length) {
      entry.hidden = next;
      writeConfig(cfg);
    }
    return { ok: true, path: resolved.clean };
  });

  // 在系统文件管理器中定位
  ipcMain.handle('library:reveal', async (_event, key, relPath) => {
    if (!LIBRARY_KEYS.has(key)) {
      throw new Error('未知的模型库');
    }
    const resolved = resolveInLibrary(key, relPath || '');
    if (!resolved) {
      throw new Error('路径非法');
    }
    if (resolved.clean) {
      shell.showItemInFolder(resolved.absolute);
    } else {
      await shell.openPath(resolved.root);
    }
    return { ok: true };
  });

  // 读取本地文件为 ArrayBuffer（大文件走流式协议，这里仅用于小的辅助资源）
  ipcMain.handle('model:readLocal', async (_event, filePath) => {
    const buffer = await fsp.readFile(String(filePath || ''));
    return buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    );
  });
}

// ---------------------------------------------------------------------------
// 菜单
// ---------------------------------------------------------------------------
function sendMenuAction(window, action) {
  if (window && !window.isDestroyed()) {
    window.webContents.send('desktop:menu', action);
  }
}

function buildMenu() {
  const template = [
    {
      label: '文件(&F)',
      submenu: [
        {
          label: '导入模型到当前库…',
          accelerator: 'CmdOrCtrl+I',
          click: (_item, window) => sendMenuAction(window, 'import-models'),
        },
        {
          label: '选定当前库目录…',
          click: (_item, window) => sendMenuAction(window, 'pick-root'),
        },
        {
          label: '在文件管理器中打开当前库',
          click: (_item, window) => sendMenuAction(window, 'reveal-root'),
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '视图(&V)',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
    {
      label: '窗口(&W)',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '最大化' },
        { role: 'close', label: '关闭' },
      ],
    },
    {
      label: '帮助(&H)',
      submenu: [
        {
          label: '关于',
          click: (_item, window) => {
            dialog.showMessageBox(window, {
              type: 'info',
              title: '关于',
              message: '永磁推进系统三维模型浏览器',
              detail:
                `版本 ${app.getVersion()}\n` +
                '模型库：\n' +
                '  · 永磁推进系统虚拟试验背景环境库\n' +
                '  · 永磁推进系统试验设备库\n\n' +
                '支持格式：GLB / GLTF / FBX / OBJ / STL / STEP / STP / VIS / VSN',
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------
// 窗口
// ---------------------------------------------------------------------------
let mainWindow = null;

function createWindow() {
  const cfg = ensureConfig();
  const saved = cfg.window || {};

  // Linux 下窗口图标不会从可执行文件读取，需要显式指定
  const windowIcon =
    process.platform === 'linux'
      ? path.join(__dirname, '..', 'build', 'icon.png')
      : undefined;

  mainWindow = new BrowserWindow({
    width: saved.width || 1600,
    height: saved.height || 940,
    x: typeof saved.x === 'number' ? saved.x : undefined,
    y: typeof saved.y === 'number' ? saved.y : undefined,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    backgroundColor: '#141414',
    title: '永磁推进系统三维模型浏览器',
    autoHideMenuBar: false,
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webgl: true,
      // 允许 file:// 弹出的本地模型选择（input[type=file]）读取大文件
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  const persistWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    const bounds = mainWindow.getBounds();
    config.window = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
    };
    try {
      writeConfig(config);
    } catch {
      // 忽略窗口状态写入失败
    }
  };
  mainWindow.on('resize', persistWindow);
  mainWindow.on('move', persistWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (DEV_SERVER_URL) {
    mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    mainWindow.loadURL('appbundle://app/index.html');
  }
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ensureConfig();
    registerProtocols();
    registerIpc();
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
