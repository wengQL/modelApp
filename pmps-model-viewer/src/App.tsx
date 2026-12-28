import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigProvider, theme, App as AntApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { Toolbar } from './components/Toolbar';
import { LibraryPanel, LibraryPanelActions } from './components/LibraryPanel';
import { SceneTree } from './components/SceneTree';
import { Viewport } from './components/Viewport';
import { PropertyPanel } from './components/PropertyPanel';
import { StatusBar } from './components/StatusBar';
import { SceneManager } from './engine';
import { useUIStore } from './stores';
import { getLibraryApi } from './services/libraryApi';
import { LibraryKey } from './types/library';
import './App.css';

function AppContent() {
  const [sceneManager, setSceneManager] = useState<SceneManager | null>(null);
  const { showSceneTree, showPropertyPanel } = useUIStore();
  const smRef = useRef<SceneManager | null>(null);
  const panelActionsRef = useRef<LibraryPanelActions | null>(null);
  const api = useMemo(() => getLibraryApi(), []);

  const [activeLibrary, setActiveLibrary] = useState<LibraryKey>('equipment');

  const handleSceneManagerReady = useCallback((sm: SceneManager) => {
    smRef.current = sm;
    setSceneManager(sm);
  }, []);

  // 读取上次激活的库
  useEffect(() => {
    let cancelled = false;
    api
      .listLibraries()
      .then((payload) => {
        if (!cancelled) {
          setActiveLibrary(payload.activeLibrary);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api]);

  // 桌面端菜单动作
  useEffect(() => {
    if (!api.onMenuAction) {
      return;
    }
    return api.onMenuAction((action) => {
      const actions = panelActionsRef.current;
      switch (action) {
        case 'import-models':
          actions?.importModels();
          break;
        case 'pick-root':
          actions?.pickRoot();
          break;
        case 'reveal-root':
          actions?.revealRoot();
          break;
        default:
          break;
      }
    });
  }, [api]);

  return (
    <div className="app-layout">
      {/* 顶部工具栏 */}
      <Toolbar sceneManager={sceneManager} />

      <div className="app-main">
        {/* 左侧模型库（背景环境库 / 试验设备库） */}
        <LibraryPanel
          sceneManager={sceneManager}
          activeLibrary={activeLibrary}
          onActiveLibraryChange={setActiveLibrary}
          actionRef={panelActionsRef}
        />

        {/* 左侧场景树 */}
        {showSceneTree && <SceneTree sceneManager={sceneManager} />}

        {/* 中间三维视口 */}
        <Viewport
          sceneManager={sceneManager}
          onSceneManagerReady={handleSceneManagerReady}
        />

        {/* 右侧属性面板 */}
        {showPropertyPanel && <PropertyPanel sceneManager={sceneManager} />}
      </div>

      {/* 底部状态栏 */}
      <StatusBar />
    </div>
  );
}

function App() {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#1890ff',
          borderRadius: 4,
          colorBgContainer: '#1f1f1f',
          colorBgElevated: '#262626',
          colorBorder: '#303030',
          colorText: '#e0e0e0',
          colorTextSecondary: '#a0a0a0',
        },
      }}
    >
      <AntApp>
        <AppContent />
      </AntApp>
    </ConfigProvider>
  );
}

export default App;
