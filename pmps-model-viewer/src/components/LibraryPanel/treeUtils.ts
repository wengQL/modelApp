import { LibraryModel, LibrarySnapshot } from '@/types/library';

export interface LibraryTreeNode {
  key: string;
  name: string;
  type: 'folder' | 'file';
  /** 相对库根目录的路径 */
  path: string;
  model?: LibraryModel;
  children: LibraryTreeNode[];
}

function createFolderNode(name: string, path: string): LibraryTreeNode {
  return {
    key: `folder:${path}`,
    name,
    type: 'folder',
    path,
    children: [],
  };
}

/**
 * 由扫描结果构建目录树。
 * folders 用于保留空文件夹，items 提供模型节点。
 */
export function buildLibraryTree(snapshot: LibrarySnapshot): LibraryTreeNode[] {
  const root = createFolderNode('', '');

  const ensureFolder = (relPath: string): LibraryTreeNode => {
    const parts = relPath.split('/').filter(Boolean);
    let current = root;
    let currentPath = '';

    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      let folder = current.children.find(
        (child) => child.type === 'folder' && child.name === part
      );
      if (!folder) {
        folder = createFolderNode(part, currentPath);
        current.children.push(folder);
      }
      current = folder;
    }
    return current;
  };

  for (const folderPath of snapshot.folders) {
    ensureFolder(folderPath);
  }

  for (const model of snapshot.items) {
    const parts = model.path.split('/').filter(Boolean);
    if (parts.length === 0) {
      continue;
    }
    const parent = ensureFolder(parts.slice(0, -1).join('/'));
    parent.children.push({
      key: `file:${model.path}`,
      name: model.name,
      type: 'file',
      path: model.path,
      model,
      children: [],
    });
  }

  const sortNodes = (nodes: LibraryTreeNode[]): void => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'folder' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
    for (const node of nodes) {
      sortNodes(node.children);
    }
  };

  sortNodes(root.children);
  return root.children;
}

/** 搜索过滤：保留命中节点及其祖先路径 */
export function filterLibraryTree(
  nodes: LibraryTreeNode[],
  query: string
): LibraryTreeNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return nodes;
  }

  const filterNode = (node: LibraryTreeNode): LibraryTreeNode | null => {
    const selfMatches =
      node.name.toLowerCase().includes(normalized) ||
      node.path.toLowerCase().includes(normalized);
    const children = node.children
      .map(filterNode)
      .filter((child): child is LibraryTreeNode => Boolean(child));

    if (selfMatches || children.length > 0) {
      return { ...node, children };
    }
    return null;
  };

  return nodes
    .map(filterNode)
    .filter((node): node is LibraryTreeNode => Boolean(node));
}

export function collectFolderKeys(nodes: LibraryTreeNode[]): string[] {
  const keys: string[] = [];
  const walk = (node: LibraryTreeNode): void => {
    if (node.type === 'folder') {
      keys.push(node.key);
      node.children.forEach(walk);
    }
  };
  nodes.forEach(walk);
  return keys;
}

export function countModels(nodes: LibraryTreeNode[]): number {
  let total = 0;
  const walk = (node: LibraryTreeNode): void => {
    if (node.type === 'file') {
      total += 1;
    }
    node.children.forEach(walk);
  };
  nodes.forEach(walk);
  return total;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatModifiedTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
