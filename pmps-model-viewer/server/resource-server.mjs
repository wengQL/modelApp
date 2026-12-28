import { createServer } from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { extname, join, normalize, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DIST_DIR = resolve(process.env.DIST_DIR || 'dist');
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'cjms';

/**
 * 两个模型库的根目录。
 * 优先使用 LIBRARY_ENV_DIR / LIBRARY_EQUIP_DIR；
 * 未设置时回退到旧的 MODEL_DIR（两个库指向同一目录）。
 */
const LEGACY_MODEL_DIR = process.env.MODEL_DIR || 'model-resources';

const LIBRARY_DEFS = [
  {
    key: 'environment',
    title: '永磁推进系统虚拟试验背景环境库',
    root: resolve(process.env.LIBRARY_ENV_DIR || LEGACY_MODEL_DIR),
  },
  {
    key: 'equipment',
    title: '永磁推进系统试验设备库',
    root: resolve(process.env.LIBRARY_EQUIP_DIR || LEGACY_MODEL_DIR),
  },
];

const LIBRARY_KEYS = new Set(LIBRARY_DEFS.map((d) => d.key));

/**
 * 「已从模型库移除」的清单（仅隐藏，硬盘文件保留）。
 * 持久化到 JSON 文件，重启后仍然生效。
 */
const HIDDEN_FILE = resolve(process.env.HIDDEN_FILE || '.pmps-hidden.json');

const hiddenState = { environment: [], equipment: [] };

function normalizeHiddenList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const clean = normalizeRelPath(item);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

async function loadHiddenState() {
  try {
    const raw = JSON.parse(await readFile(HIDDEN_FILE, 'utf8'));
    for (const key of LIBRARY_KEYS) {
      hiddenState[key] = normalizeHiddenList(raw && raw[key]);
    }
  } catch {
    // 文件不存在或损坏时按空清单处理
  }
}

async function saveHiddenState() {
  await writeFile(HIDDEN_FILE, JSON.stringify(hiddenState, null, 2), 'utf8');
}

function getHiddenSet(key) {
  return new Set(hiddenState[key] || []);
}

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

const STATIC_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.wasm', 'application/wasm'],
]);

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function getAuth(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) {
    return null;
  }

  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    if (separator < 0) {
      return null;
    }
    return {
      username: decoded.slice(0, separator),
      password: decoded.slice(separator + 1),
    };
  } catch {
    return null;
  }
}

function requireAdmin(req, res) {
  const auth = getAuth(req);
  if (!auth || auth.username !== ADMIN_USER || auth.password !== ADMIN_PASSWORD) {
    res.writeHead(401, {
      'Content-Type': 'application/json; charset=utf-8',
      'WWW-Authenticate': 'Basic realm="PMPS Model Viewer"',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ error: '需要管理员登录' }));
    return false;
  }
  return true;
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value || '');
  } catch {
    return '';
  }
}

function normalizeRelPath(value) {
  const decoded = safeDecode(value).replace(/\\/g, '/');
  const clean = normalize(decoded).replace(/\\/g, '/').replace(/^(\.\.\/)+/, '');
  return clean === '.' ? '' : clean.replace(/^\/+/, '');
}

function getLibrary(key) {
  return LIBRARY_DEFS.find((d) => d.key === key) || null;
}

function resolveInLibrary(key, relPath) {
  const library = getLibrary(key);
  if (!library) {
    return null;
  }
  const clean = normalizeRelPath(relPath);
  const absolute = resolve(library.root, clean);
  const rel = relative(library.root, absolute);
  const inside =
    absolute === library.root ||
    (rel !== '..' && !rel.startsWith('..') && !rel.includes(`..${sep}`));
  return { root: library.root, clean, absolute, inside };
}

function isSupportedModel(fileName) {
  return MODEL_EXTENSIONS.has(extname(fileName).toLowerCase());
}

async function scanLibrary(key) {
  const library = getLibrary(key);
  await mkdir(library.root, { recursive: true });

  const hidden = getHiddenSet(key);
  const items = [];
  const folders = [];
  const hiddenItems = [];

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const absolute = join(dir, entry.name);
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        folders.push(relPath);
        await walk(absolute, relPath);
        continue;
      }

      if (!entry.isFile() || !isSupportedModel(entry.name)) {
        continue;
      }

      const info = await stat(absolute);
      const model = {
        name: entry.name,
        path: relPath,
        extension: extname(entry.name).slice(1).toLowerCase(),
        size: info.size,
        modifiedAt: info.mtime.toISOString(),
        url: `/models/${key}/${relPath
          .split('/')
          .map((segment) => encodeURIComponent(segment))
          .join('/')}`,
      };

      // 已从库中移除的模型只放进 hiddenItems，不进入正常列表
      if (hidden.has(relPath)) {
        hiddenItems.push(model);
        continue;
      }

      items.push(model);
    }
  }

  await walk(library.root, '');
  return { key, root: library.root, items, folders, hiddenItems };
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  if (chunks.length === 0) {
    return {};
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    if (!requireAdmin(req, res)) {
      return;
    }
    sendJson(res, 200, { ok: true, username: ADMIN_USER });
    return;
  }

  if (url.pathname === '/api/libraries' && req.method === 'GET') {
    sendJson(res, 200, {
      libraries: LIBRARY_DEFS.map((d) => ({ key: d.key, root: d.root })),
      activeLibrary: 'equipment',
    });
    return;
  }

  if (url.pathname === '/api/libraries/active' && req.method === 'POST') {
    await readJsonBody(req);
    sendJson(res, 200, { ok: true });
    return;
  }

  const match = url.pathname.match(/^\/api\/libraries\/([a-z]+)\/(\w+)$/);
  if (match) {
    const key = match[1];
    const action = match[2];
    if (!LIBRARY_KEYS.has(key)) {
      sendError(res, 404, '未知的模型库');
      return;
    }

    if (action === 'scan' && req.method === 'GET') {
      sendJson(res, 200, await scanLibrary(key));
      return;
    }

    if (action === 'folders' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const parent = normalizeRelPath(body.parentDir || '');
      if (!name || /[\\/:*?"<>|]/.test(name)) {
        sendError(res, 400, '文件夹名称非法');
        return;
      }
      const relPath = parent ? `${parent}/${name}` : name;
      const resolved = resolveInLibrary(key, relPath);
      if (!resolved || !resolved.inside) {
        sendError(res, 400, '目标目录非法');
        return;
      }
      await mkdir(resolved.absolute, { recursive: true });
      sendJson(res, 201, { path: resolved.clean });
      return;
    }

    if (action === 'models' && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) {
        return;
      }
      const resolved = resolveInLibrary(key, url.searchParams.get('path') || '');
      if (!resolved || !resolved.inside || !resolved.clean) {
        sendError(res, 400, '非法资源路径');
        return;
      }
      if (!isSupportedModel(resolved.clean)) {
        sendError(res, 400, '不支持该文件类型');
        return;
      }
      try {
        const info = await stat(resolved.absolute);
        if (!info.isFile()) {
          sendError(res, 400, '只能移除文件');
          return;
        }
      } catch {
        sendError(res, 404, '资源不存在');
        return;
      }
      // 仅从库列表中隐藏，绝不删除硬盘文件
      if (!hiddenState[key]) hiddenState[key] = [];
      if (!hiddenState[key].includes(resolved.clean)) {
        hiddenState[key].push(resolved.clean);
        await saveHiddenState();
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (action === 'restore' && req.method === 'POST') {
      if (!requireAdmin(req, res)) {
        return;
      }
      const resolved = resolveInLibrary(key, url.searchParams.get('path') || '');
      if (!resolved || !resolved.inside || !resolved.clean) {
        sendError(res, 400, '非法资源路径');
        return;
      }
      const list = hiddenState[key] || [];
      const next = list.filter((item) => item !== resolved.clean);
      if (next.length !== list.length) {
        hiddenState[key] = next;
        await saveHiddenState();
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (action === 'upload' && req.method === 'POST') {
      if (!requireAdmin(req, res)) {
        return;
      }
      const rawName = url.searchParams.get('name') || '';
      const fileName =
        normalizeRelPath(rawName).split('/').filter(Boolean).pop() || '';
      if (!fileName || !isSupportedModel(fileName)) {
        sendError(res, 400, '不支持的模型文件名');
        return;
      }
      const dir = normalizeRelPath(url.searchParams.get('dir') || '');
      const resolved = resolveInLibrary(key, dir);
      if (!resolved || !resolved.inside) {
        sendError(res, 400, '目标目录非法');
        return;
      }
      await mkdir(resolved.absolute, { recursive: true });

      const targetPath = join(resolved.absolute, fileName);
      await pipeline(req, createWriteStream(targetPath, { flags: 'w' }));
      const uploadedRel = resolved.clean
        ? `${resolved.clean}/${fileName}`
        : fileName;
      // 若该路径此前被移出库列表，上传后自动恢复显示
      const list = hiddenState[key] || [];
      const next = list.filter((item) => item !== uploadedRel);
      if (next.length !== list.length) {
        hiddenState[key] = next;
        await saveHiddenState();
      }
      sendJson(res, 201, { path: uploadedRel });
      return;
    }
  }

  sendError(res, 404, 'API 不存在');
}

async function serveModel(req, res, url) {
  const segments = url.pathname
    .slice('/models/'.length)
    .split('/')
    .filter(Boolean);
  const key = segments.shift();
  if (!key || !LIBRARY_KEYS.has(key)) {
    sendError(res, 404, '未知的模型库');
    return;
  }

  const relPath = segments.map((segment) => safeDecode(segment)).join('/');
  const resolved = resolveInLibrary(key, relPath);
  if (!resolved || !resolved.inside || !resolved.clean) {
    sendError(res, 404, '资源不存在');
    return;
  }

  try {
    const info = await stat(resolved.absolute);
    if (!info.isFile()) {
      sendError(res, 404, '资源不存在');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
    });
    createReadStream(resolved.absolute).pipe(res);
  } catch {
    sendError(res, 404, '资源不存在');
  }
}

async function serveStatic(req, res, url) {
  const requestPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const clean = normalizeRelPath(requestPath);
  const absolute = resolve(DIST_DIR, clean);
  const rel = relative(DIST_DIR, absolute);
  if (rel.startsWith('..') || rel === '..') {
    sendError(res, 403, '禁止访问');
    return;
  }

  try {
    const info = await stat(absolute);
    if (info.isFile()) {
      const type =
        STATIC_TYPES.get(extname(absolute).toLowerCase()) ||
        'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': info.size,
        'Cache-Control': type.startsWith('text/html')
          ? 'no-store'
          : 'public, max-age=31536000, immutable',
      });
      createReadStream(absolute).pipe(res);
      return;
    }
  } catch {
    // 回退到 SPA 首页
  }

  const indexPath = resolve(DIST_DIR, 'index.html');
  try {
    const info = await stat(indexPath);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
    });
    createReadStream(indexPath).pipe(res);
  } catch {
    sendError(res, 404, 'dist/index.html 不存在，请先运行 npm run build');
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    if (url.pathname.startsWith('/models/')) {
      await serveModel(req, res, url);
      return;
    }

    await serveStatic(req, res, url);
  } catch (error) {
    console.error(error);
    sendError(res, 500, '服务器内部错误');
  }
});

for (const def of LIBRARY_DEFS) {
  await mkdir(def.root, { recursive: true });
}

await loadHiddenState();

server.listen(PORT, HOST, () => {
  console.log(`永磁推进系统三维模型浏览器（Web 模式）: http://${HOST}:${PORT}`);
  console.log(`Static dist: ${DIST_DIR}`);
  for (const def of LIBRARY_DEFS) {
    console.log(`[${def.key}] ${def.title}: ${def.root}`);
  }
});
