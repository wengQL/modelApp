import { useRef, useCallback, useState } from 'react';
import { Button, Space, message, Tooltip, Divider, ColorPicker } from 'antd';
import {
  EnvironmentOutlined,
  CameraOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useUIStore, useRenderSettingsStore } from '@/stores';
import { SceneManager } from '@/engine';
import { RenderSettingsPanel } from '@/components/RenderSettingsPanel';
import './Toolbar.css';

interface ToolbarProps {
  sceneManager: SceneManager | null;
}

export function Toolbar({ sceneManager }: ToolbarProps) {
  const hdrInputRef = useRef<HTMLInputElement>(null);
  const [renderPanelOpen, setRenderPanelOpen] = useState(false);
  const { showSceneTree, showPropertyPanel, toggleSceneTree, togglePropertyPanel } =
    useUIStore();
  const postProcessingOn = useRenderSettingsStore((s) => s.settings.postProcessing);

  const handleLoadHDR = useCallback(() => {
    hdrInputRef.current?.click();
  }, []);

  const handleHDRSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0 || !sceneManager) return;
      const file = files[0];
      const url = URL.createObjectURL(file);
      await sceneManager.getEnvironmentManager().loadHDR(url);
      URL.revokeObjectURL(url);
      if (hdrInputRef.current) hdrInputRef.current.value = '';
    },
    [sceneManager]
  );

  const handleResetCamera = useCallback(() => {
    sceneManager?.resetCamera();
  }, [sceneManager]);

  const handleBackgroundChange = useCallback(
    (_: unknown, hex: string) => {
      sceneManager?.getEnvironmentManager().setBackground(hex);
    },
    [sceneManager]
  );

  const handleRemoveHDR = useCallback(() => {
    sceneManager?.getEnvironmentManager().removeHDR();
    message.success('已清除 HDR 环境，恢复纯色背景');
  }, [sceneManager]);

  return (
    <div className="toolbar">
      <Space size="small" wrap>
        <Tooltip title="复位相机">
          <Button icon={<CameraOutlined />} onClick={handleResetCamera} />
        </Tooltip>

        <Divider type="vertical" />

        <Tooltip title="加载 HDR 环境">
          <Button icon={<EnvironmentOutlined />} onClick={handleLoadHDR}>
            HDR
          </Button>
        </Tooltip>

        <Tooltip title="清除 HDR">
          <Button size="small" onClick={handleRemoveHDR}>
            清除HDR
          </Button>
        </Tooltip>

        <ColorPicker
          defaultValue="#1a1a1a"
          onChange={handleBackgroundChange}
          size="small"
        />

        <Divider type="vertical" />

        <Tooltip title="渲染增强：环境光遮蔽、反射、泛光、环境光照">
          <Button
            type={postProcessingOn ? 'primary' : 'default'}
            icon={<ThunderboltOutlined />}
            onClick={() => setRenderPanelOpen(true)}
          >
            渲染增强
          </Button>
        </Tooltip>

        <Divider type="vertical" />

        <Tooltip title="场景树">
          <Button
            type={showSceneTree ? 'primary' : 'default'}
            size="small"
            onClick={toggleSceneTree}
          >
            场景树
          </Button>
        </Tooltip>

        <Tooltip title="属性面板">
          <Button
            type={showPropertyPanel ? 'primary' : 'default'}
            size="small"
            onClick={togglePropertyPanel}
          >
            属性面板
          </Button>
        </Tooltip>
      </Space>

      <input
        ref={hdrInputRef}
        type="file"
        accept=".hdr,.exr"
        style={{ display: 'none' }}
        onChange={handleHDRSelect}
      />

      <RenderSettingsPanel
        open={renderPanelOpen}
        onClose={() => setRenderPanelOpen(false)}
      />
    </div>
  );
}
