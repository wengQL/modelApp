import {
  ImportResult,
  LIBRARY_DEFINITIONS,
  LibraryInfo,
  LibraryKey,
  LibraryListPayload,
  LibrarySnapshot,
  WebLibraryApi,
} from '@/types/library';

/**
 * 浏览器模式下的模型库实现。
 *
 * 桌面端不会用到本文件；它只是让同一套前端在 Web 部署下仍可运行。
 * 库目录由服务端环境变量决定，浏览器无法弹出目录选择框，
 * 因此「选定目录」「导入本地文件」「在文件管理器中定位」在 Web 模式下不可用，
 * 上传改为走文件选择框 + 管理员登录。
 */

interface WebLibraryListResponse {
  libraries: Array<{ key: LibraryKey; root: string }>;
  activeLibrary?: LibraryKey;
}

const ADMIN_SESSION_KEY = 'pmps-model-viewer-admin-session';

export interface AdminSession {
  username: string;
  password: string;
}

export function getStoredAdminSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (parsed.username && parsed.password) return parsed;
  } catch {
    // 忽略损坏的会话数据
  }
  return null;
}

export function storeAdminSession(session: AdminSession): void {
  sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
}

export function clearAdminSession(): void {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
}

function encodeAuth(session: AdminSession): string {
  return `Basic ${btoa(`${session.username}:${session.password}`)}`;
}

async function parseJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (data && (data.error as string)) || `HTTP ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

function buildInfo(key: LibraryKey, root: string): LibraryInfo {
  const def = LIBRARY_DEFINITIONS.find((d) => d.key === key)!;
  return { key, title: def.title, shortTitle: def.shortTitle, root };
}

export function createWebLibraryApi(): WebLibraryApi {
  return {
    isDesktop: false,

    async listLibraries(): Promise<LibraryListPayload> {
      const data = await parseJson<WebLibraryListResponse>(
        await fetch('/api/libraries')
      );
      return {
        libraries: data.libraries.map((item) => buildInfo(item.key, item.root)),
        activeLibrary: data.activeLibrary || 'equipment',
        desktop: false,
      };
    },

    async setActiveLibrary(key: LibraryKey): Promise<void> {
      await fetch('/api/libraries/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      }).catch(() => undefined);
    },

    async pickLibraryRoot(): Promise<{
      canceled: boolean;
      libraries: LibraryInfo[];
    }> {
      throw new Error('浏览器模式下无法选定目录，请使用桌面端或在服务端配置');
    },

    async scanLibrary(key: LibraryKey): Promise<LibrarySnapshot> {
      return parseJson<LibrarySnapshot>(
        await fetch(`/api/libraries/${key}/scan`)
      );
    },

    async importModels(): Promise<ImportResult> {
      throw new Error('浏览器模式下请使用「上传」按钮');
    },

    async createFolder(
      key: LibraryKey,
      parentDir: string,
      folderName: string
    ): Promise<{ path: string }> {
      return parseJson<{ path: string }>(
        await fetch(`/api/libraries/${key}/folders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentDir, name: folderName }),
        })
      );
    },

    async removeFromLibrary(key: LibraryKey, relPath: string): Promise<void> {
      const session = getStoredAdminSession();
      if (!session) {
        throw new Error('需要管理员登录');
      }
      await parseJson<{ ok: boolean }>(
        await fetch(
          `/api/libraries/${key}/models?path=${encodeURIComponent(relPath)}`,
          {
            method: 'DELETE',
            headers: { Authorization: encodeAuth(session) },
          }
        )
      );
    },

    async restoreToLibrary(key: LibraryKey, relPath: string): Promise<void> {
      const session = getStoredAdminSession();
      if (!session) {
        throw new Error('需要管理员登录');
      }
      await parseJson<{ ok: boolean }>(
        await fetch(
          `/api/libraries/${key}/restore?path=${encodeURIComponent(relPath)}`,
          {
            method: 'POST',
            headers: { Authorization: encodeAuth(session) },
          }
        )
      );
    },

    async revealInLibrary(): Promise<void> {
      throw new Error('浏览器模式下不支持在文件管理器中定位');
    },

    // ---------------- Web 专有：上传与管理员登录 ----------------

    async loginAdmin(session: AdminSession): Promise<void> {
      await parseJson<{ ok: boolean }>(
        await fetch('/api/auth/login', {
          method: 'POST',
          headers: { Authorization: encodeAuth(session) },
        })
      );
    },

    async uploadModels(
      key: LibraryKey,
      files: File[],
      targetDir: string
    ): Promise<ImportResult> {
      const session = getStoredAdminSession();
      if (!session) {
        throw new Error('需要管理员登录');
      }

      const imported: Array<{ name: string; path: string }> = [];
      const skipped: Array<{ name: string; reason: string }> = [];

      for (const file of files) {
        try {
          const query = new URLSearchParams({
            name: file.name,
            dir: targetDir || '',
          });
          const data = await parseJson<{ path: string }>(
            await fetch(`/api/libraries/${key}/upload?${query.toString()}`, {
              method: 'POST',
              headers: {
                Authorization: encodeAuth(session),
                'Content-Type': 'application/octet-stream',
              },
              body: file,
            })
          );
          imported.push({ name: file.name, path: data.path });
        } catch (error) {
          skipped.push({
            name: file.name,
            reason: error instanceof Error ? error.message : '上传失败',
          });
        }
      }

      return { canceled: false, imported, skipped };
    },
  };
}
