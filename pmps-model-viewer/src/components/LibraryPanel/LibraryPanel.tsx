import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp,
  Button,
  Empty,
  Input,
  Modal,
  Segmented,
  Space,
  Tooltip,
  Typography,
} from 'antd';
import {
  CaretDownOutlined,
  CaretRightOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  FileOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  ImportOutlined,
  LoginOutlined,
  LogoutOutlined,
  ReloadOutlined,
  SearchOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { SceneManager } from '@/engine';
import {
  LIBRARY_DEFINITIONS,
  LibraryInfo,
  LibraryKey,
  LibraryModel,
  LibrarySnapshot,
  SUPPORTED_MODEL_EXTENSIONS,
} from '@/types/library';
import {
  AdminSession,
  clearAdminSession,
  getLibraryApi,
  getStoredAdminSession,
  storeAdminSession,
} from '@/services/libraryApi';
import {
  LibraryTreeNode,
  buildLibraryTree,
  collectFolderKeys,
  countModels,
  filterLibraryTree,
  formatFileSize,
  formatModifiedTime,
} from './treeUtils';
import './LibraryPanel.css';

const { Text } = Typography;

interface LibraryPanelProps {
  sceneManager: SceneManager | null;
  /** 面板当前选中的库（受控，便于菜单动作联动） */
  activeLibrary: LibraryKey;
  onActiveLibraryChange: (key: LibraryKey) => void;
  /** 供外部（工具栏/菜单）触发动作 */
  actionRef?: React.MutableRefObject<LibraryPanelActions | null>;
}

export interface LibraryPanelActions {
  refresh: () => Promise<void>;
  importModels: () => Promise<void>;
  pickRoot: () => Promise<void>;
  revealRoot: () => Promise<void>;
}

export function LibraryPanel({
  sceneManager,
  activeLibrary,
  onActiveLibraryChange,
  actionRef,
}: LibraryPanelProps) {
  const { message, modal } = AntApp.useApp();
  const api = useMemo(() => getLibraryApi(), []);
  const isDesktop = api.isDesktop;

  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [libraries, setLibraries] = useState<LibraryInfo[]>([]);
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [selectedFolder, setSelectedFolder] = useState<string>('');

  // 浏览器模式下的管理员会话
  const [adminSession, setAdminSession] = useState<AdminSession | null>(() =>
    isDesktop ? null : getStoredAdminSession()
  );
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [removedModalOpen, setRemovedModalOpen] = useState(false);

  const activeInfo = useMemo(
    () => libraries.find((item) => item.key === activeLibrary) || null,
    [libraries, activeLibrary]
  );
  const activeDef = useMemo(
    () => LIBRARY_DEFINITIONS.find((d) => d.key === activeLibrary)!,
    [activeLibrary]
  );

  const tree = useMemo(
    () => (snapshot ? buildLibraryTree(snapshot) : []),
    [snapshot]
  );
  const visibleTree = useMemo(
    () => filterLibraryTree(tree, searchText),
    [tree, searchText]
  );
  const effectiveExpandedKeys = useMemo(() => {
    if (!searchText.trim()) {
      return expandedKeys;
    }
    return new Set(collectFolderKeys(visibleTree));
  }, [expandedKeys, searchText, visibleTree]);
  const modelCount = useMemo(() => countModels(tree), [tree]);
  const hiddenCount = snapshot?.hiddenItems?.length || 0;

  // ------------------------------------------------------------------
  // 数据加载
  // ------------------------------------------------------------------
  const loadLibraries = useCallback(async () => {
    const payload = await api.listLibraries();
    setLibraries(payload.libraries);
    return payload;
  }, [api]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.scanLibrary(activeLibrary);
      setSnapshot(next);
      setExpandedKeys(new Set(collectFolderKeys(buildLibraryTree(next))));
      setSelectedFolder('');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '读取模型库失败');
    } finally {
      setLoading(false);
    }
  }, [api, activeLibrary, message]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadLibraries();
        if (!cancelled) {
          await refresh();
        }
      } catch (error) {
        if (!cancelled) {
          message.error(
            error instanceof Error ? error.message : '读取模型库配置失败'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadLibraries, refresh, message]);

  // ------------------------------------------------------------------
  // 动作
  // ------------------------------------------------------------------
  const handleLoadModel = useCallback(
    async (model: LibraryModel) => {
      if (!sceneManager) {
        message.warning('三维场景尚未初始化');
        return;
      }
      await sceneManager.loadModelFromUrl(model.url, model.name, model.size);
    },
    [sceneManager, message]
  );

  const handlePickRoot = useCallback(async () => {
    if (!isDesktop) {
      message.warning('浏览器模式下无法选定目录，请使用桌面端');
      return;
    }
    setBusy(true);
    try {
      const result = await api.pickLibraryRoot(activeLibrary);
      setLibraries(result.libraries);
      if (result.canceled) {
        return;
      }
      message.success(`已选定「${activeDef.shortTitle}」目录`);
      await refresh();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '选定目录失败');
    } finally {
      setBusy(false);
    }
  }, [api, activeLibrary, activeDef, isDesktop, message, refresh]);

  const handleImport = useCallback(async () => {
    if (!isDesktop) {
      if (!adminSession) {
        setLoginOpen(true);
        return;
      }
      uploadInputRef.current?.click();
      return;
    }

    setBusy(true);
    try {
      const result = await api.importModels(activeLibrary, selectedFolder);
      if (result.canceled) {
        return;
      }
      if (result.imported.length > 0) {
        message.success(`已导入 ${result.imported.length} 个模型`);
      }
      if (result.skipped.length > 0) {
        message.warning(
          `有 ${result.skipped.length} 个文件未导入：${result.skipped
            .map((item) => `${item.name}（${item.reason}）`)
            .join('、')}`
        );
      }
      await refresh();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }, [
    api,
    activeLibrary,
    adminSession,
    isDesktop,
    message,
    refresh,
    selectedFolder,
  ]);

  const handleUploadSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (!files || files.length === 0 || !api.uploadModels) {
        return;
      }

      setBusy(true);
      try {
        const result = await api.uploadModels(
          activeLibrary,
          Array.from(files),
          selectedFolder
        );
        if (result.imported.length > 0) {
          message.success(`已上传 ${result.imported.length} 个模型`);
        }
        if (result.skipped.length > 0) {
          message.warning(
            `有 ${result.skipped.length} 个文件未上传：${result.skipped
              .map((item) => `${item.name}（${item.reason}）`)
              .join('、')}`
          );
        }
        await refresh();
      } catch (error) {
        message.error(error instanceof Error ? error.message : '上传失败');
      } finally {
        setBusy(false);
        if (uploadInputRef.current) {
          uploadInputRef.current.value = '';
        }
      }
    },
    [api, activeLibrary, message, refresh, selectedFolder]
  );

  const handleRemove = useCallback(
    (model: LibraryModel) => {
      if (!isDesktop && !adminSession) {
        setLoginOpen(true);
        return;
      }

      modal.confirm({
        title: '从模型库中移除',
        content: (
          <div>
            <div>确定从模型库中移除「{model.path}」？</div>
            <div style={{ marginTop: 8, color: '#8c8c8c', fontSize: 12 }}>
              硬盘上的模型文件不会被删除，只是从库列表中隐藏。
              可在「已移除」中随时恢复。
            </div>
          </div>
        ),
        okText: '移除',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: async () => {
          await api.removeFromLibrary(activeLibrary, model.path);
          message.success('已从模型库中移除（硬盘文件保留）');
          await refresh();
        },
      });
    },
    [api, activeLibrary, adminSession, isDesktop, message, modal, refresh]
  );

  const handleRestore = useCallback(
    async (relPath: string) => {
      try {
        await api.restoreToLibrary(activeLibrary, relPath);
        message.success('已恢复到模型库');
        await refresh();
      } catch (error) {
        message.error(error instanceof Error ? error.message : '恢复失败');
      }
    },
    [api, activeLibrary, message, refresh]
  );

  const handleRestoreAll = useCallback(async () => {
    const list = snapshot?.hiddenItems || [];
    if (list.length === 0) {
      return;
    }
    try {
      for (const item of list) {
        await api.restoreToLibrary(activeLibrary, item.path);
      }
      message.success(`已恢复 ${list.length} 个模型`);
      await refresh();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '恢复失败');
    }
  }, [api, activeLibrary, message, refresh, snapshot]);

  const handleReveal = useCallback(
    async (relPath: string) => {
      if (!isDesktop) {
        message.warning('浏览器模式下不支持在文件管理器中定位');
        return;
      }
      try {
        await api.revealInLibrary(activeLibrary, relPath);
      } catch (error) {
        message.error(error instanceof Error ? error.message : '打开失败');
      }
    },
    [api, activeLibrary, isDesktop, message]
  );

  const handleCreateFolder = useCallback(async () => {
    const name = folderName.trim();
    if (!name) {
      message.warning('请输入文件夹名称');
      return;
    }
    setBusy(true);
    try {
      await api.createFolder(activeLibrary, selectedFolder, name);
      message.success('文件夹已创建');
      setFolderModalOpen(false);
      setFolderName('');
      await refresh();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '创建失败');
    } finally {
      setBusy(false);
    }
  }, [api, activeLibrary, folderName, message, refresh, selectedFolder]);

  const handleLogin = useCallback(async () => {
    if (!api.loginAdmin) {
      return;
    }
    const session = { username, password };
    setBusy(true);
    try {
      await api.loginAdmin(session);
      storeAdminSession(session);
      setAdminSession(session);
      setLoginOpen(false);
      setPassword('');
      message.success('管理员已登录');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '登录失败');
    } finally {
      setBusy(false);
    }
  }, [api, message, password, username]);

  const handleLogout = useCallback(() => {
    clearAdminSession();
    setAdminSession(null);
    message.success('已退出管理员');
  }, [message]);

  const toggleFolder = useCallback((key: string) => {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // 对外暴露动作，供菜单 / 工具栏调用
  useEffect(() => {
    if (!actionRef) {
      return;
    }
    actionRef.current = {
      refresh,
      importModels: handleImport,
      pickRoot: handlePickRoot,
      revealRoot: () => handleReveal(''),
    };
    return () => {
      actionRef.current = null;
    };
  }, [actionRef, refresh, handleImport, handlePickRoot, handleReveal]);

  // ------------------------------------------------------------------
  // 渲染
  // ------------------------------------------------------------------
  const renderNode = (node: LibraryTreeNode, depth: number): React.ReactNode => {
    const isFolder = node.type === 'folder';
    const isExpanded = effectiveExpandedKeys.has(node.key);
    const model = node.model;
    const isSelectedFolder = isFolder && selectedFolder === node.path;

    return (
      <div key={node.key}>
        <div
          className={`library-tree-node ${isFolder ? 'folder' : 'file'}${
            isSelectedFolder ? ' selected' : ''
          }`}
          style={{ paddingLeft: 10 + depth * 16 }}
          onClick={() => {
            if (isFolder) {
              toggleFolder(node.key);
              setSelectedFolder(node.path);
            } else if (model) {
              setSelectedFolder('');
              handleLoadModel(model);
            }
          }}
        >
          <span className="library-tree-expander">
            {isFolder ? (
              isExpanded ? (
                <CaretDownOutlined />
              ) : (
                <CaretRightOutlined />
              )
            ) : (
              <span />
            )}
          </span>
          <span className="library-tree-icon">
            {isFolder ? (
              isExpanded ? (
                <FolderOpenOutlined />
              ) : (
                <FolderOutlined />
              )
            ) : (
              <FileOutlined />
            )}
          </span>
          <div className="library-tree-main">
            <Text className="library-name" title={node.path || node.name}>
              {node.name}
            </Text>
            {!isFolder && model && (
              <div className="library-meta">
                <Text type="secondary">{model.extension.toUpperCase()}</Text>
                <Text type="secondary">{formatFileSize(model.size)}</Text>
                <Text type="secondary">{formatModifiedTime(model.modifiedAt)}</Text>
              </div>
            )}
          </div>
          {!isFolder && model && (
            <span className="library-tree-actions">
              {isDesktop && (
                <Tooltip title="在文件管理器中定位">
                  <Button
                    size="small"
                    type="text"
                    icon={<FolderOpenOutlined />}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleReveal(model.path);
                    }}
                  />
                </Tooltip>
              )}
              <Tooltip title="从模型库中移除（不删除硬盘文件）">
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleRemove(model);
                  }}
                />
              </Tooltip>
            </span>
          )}
        </div>
        {isFolder &&
          isExpanded &&
          node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const hasVisibleNodes = visibleTree.length > 0;
  const isSearching = searchText.trim().length > 0;

  return (
    <div className="library-panel">
      <div className="library-panel-header">
        <Text strong className="library-panel-title">
          模型库
        </Text>
        <Text type="secondary" className="library-panel-count">
          {modelCount} 个模型
        </Text>
      </div>

      <div className="library-switcher">
        <Segmented
          block
          value={activeLibrary}
          onChange={(value) => {
            const key = value as LibraryKey;
            onActiveLibraryChange(key);
            api.setActiveLibrary(key).catch(() => undefined);
          }}
          options={LIBRARY_DEFINITIONS.map((def) => ({
            label: def.shortTitle,
            value: def.key,
          }))}
        />
      </div>

      <div className="library-current">
        <Tooltip title={activeDef.title}>
          <Text className="library-full-title">{activeDef.title}</Text>
        </Tooltip>
        <Tooltip title={activeInfo?.root || ''}>
          <Text
            type="secondary"
            className="library-root"
            onClick={() => handleReveal('')}
          >
            {activeInfo?.root || '未选定目录'}
          </Text>
        </Tooltip>
      </div>

      <div className="library-toolbar">
        {isDesktop ? (
          <Tooltip title="选定该库的根目录">
            <Button
              size="small"
              icon={<FolderOpenOutlined />}
              onClick={handlePickRoot}
              loading={busy}
            >
              选定目录
            </Button>
          </Tooltip>
        ) : (
          <Tooltip title="浏览器模式下目录由服务端配置">
            <Button size="small" icon={<FolderOpenOutlined />} disabled>
              选定目录
            </Button>
          </Tooltip>
        )}

        <Tooltip title={selectedFolder ? `导入到 ${selectedFolder}` : '导入模型到该库'}>
          <Button
            size="small"
            type="primary"
            icon={isDesktop ? <ImportOutlined /> : <CloudUploadOutlined />}
            onClick={handleImport}
            loading={busy}
          >
            {isDesktop ? '导入模型' : '上传模型'}
          </Button>
        </Tooltip>

        <Tooltip title="新建文件夹">
          <Button
            size="small"
            icon={<FolderAddOutlined />}
            onClick={() => setFolderModalOpen(true)}
          />
        </Tooltip>

        <Tooltip title="刷新模型库">
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={refresh}
            loading={loading}
          />
        </Tooltip>

        <Tooltip title="查看已从模型库移除的模型，可恢复">
          <Button
            size="small"
            icon={<UndoOutlined />}
            onClick={() => setRemovedModalOpen(true)}
          >
            已移除{hiddenCount > 0 ? `（${hiddenCount}）` : ''}
          </Button>
        </Tooltip>

        {!isDesktop &&
          (adminSession ? (
            <Tooltip title={`退出管理员：${adminSession.username}`}>
              <Button size="small" icon={<LogoutOutlined />} onClick={handleLogout} />
            </Tooltip>
          ) : (
            <Tooltip title="管理员登录">
              <Button
                size="small"
                icon={<LoginOutlined />}
                onClick={() => setLoginOpen(true)}
              />
            </Tooltip>
          ))}
      </div>

      {selectedFolder && (
        <div className="library-target-hint">
          <Text type="secondary" ellipsis title={selectedFolder}>
            导入目标：{selectedFolder}
          </Text>
          <Button size="small" type="link" onClick={() => setSelectedFolder('')}>
            改为根目录
          </Button>
        </div>
      )}

      <div className="library-search">
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索模型名称或路径"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
        />
      </div>

      <div className="library-content">
        {!hasVisibleNodes ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              isSearching
                ? '没有匹配的模型'
                : isDesktop
                ? '该库暂无模型，点击「导入模型」添加'
                : '该库暂无模型'
            }
            style={{ marginTop: 40 }}
          />
        ) : (
          <div className="library-tree">
            {visibleTree.map((node) => renderNode(node, 0))}
          </div>
        )}
      </div>

      <input
        ref={uploadInputRef}
        type="file"
        accept={SUPPORTED_MODEL_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
        multiple
        style={{ display: 'none' }}
        onChange={handleUploadSelect}
      />

      <Modal
        title="新建文件夹"
        open={folderModalOpen}
        okText="创建"
        cancelText="取消"
        confirmLoading={busy}
        onOk={handleCreateFolder}
        onCancel={() => setFolderModalOpen(false)}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Text type="secondary">
            位置：{selectedFolder ? `${activeDef.shortTitle}/${selectedFolder}` : activeDef.shortTitle}
          </Text>
          <Input
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            placeholder="文件夹名称"
            onPressEnter={handleCreateFolder}
          />
        </Space>
      </Modal>

      <Modal
        title="管理员登录"
        open={loginOpen}
        okText="登录"
        cancelText="取消"
        confirmLoading={busy}
        onOk={handleLogin}
        onCancel={() => setLoginOpen(false)}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="管理员账号"
          />
          <Input.Password
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="管理员密码"
            onPressEnter={handleLogin}
          />
        </Space>
      </Modal>

      <Modal
        title="已从模型库移除的模型"
        open={removedModalOpen}
        onCancel={() => setRemovedModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setRemovedModalOpen(false)}>
            关闭
          </Button>,
          <Button
            key="all"
            type="primary"
            disabled={hiddenCount === 0}
            onClick={handleRestoreAll}
          >
            全部恢复
          </Button>,
        ]}
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
          这些模型只是从库列表中隐藏，硬盘上的文件仍然存在。
        </Text>
        {hiddenCount === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="没有被移除的模型"
          />
        ) : (
          <div className="library-removed-list">
            {snapshot?.hiddenItems?.map((item) => (
              <div key={item.path} className="library-removed-item">
                <div className="library-removed-main">
                  <Text className="library-name" title={item.path}>
                    {item.path}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {formatFileSize(item.size)}
                  </Text>
                </div>
                <Button
                  size="small"
                  type="link"
                  icon={<UndoOutlined />}
                  onClick={() => handleRestore(item.path)}
                >
                  恢复
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
