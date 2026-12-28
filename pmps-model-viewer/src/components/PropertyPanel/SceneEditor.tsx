import { useCallback } from 'react';
import {
  Slider,
  ColorPicker,
  Typography,
  Space,
  Divider,
  Button,
  Switch,
  InputNumber,
} from 'antd';
import { useSceneStore, useModelStore } from '@/stores';
import { SceneManager } from '@/engine';

const { Text } = Typography;

interface SceneEditorProps {
  sceneManager: SceneManager | null;
}

export function SceneEditor({ sceneManager }: SceneEditorProps) {
  const environment = useSceneStore((s) => s.environment);
  const models = useModelStore((s) => s.models);
  const selectedModelId = useModelStore((s) => s.selectedModelId);

  const handleBackgroundChange = useCallback(
    (_: unknown, hex: string) => {
      sceneManager?.getEnvironmentManager()?.setBackground(hex);
    },
    [sceneManager]
  );

  const handleExposureChange = useCallback(
    (v: number | null) => {
      if (v !== null) {
        sceneManager?.getEnvironmentManager()?.setExposure(v);
      }
    },
    [sceneManager]
  );

  const handleClearHDR = useCallback(() => {
    sceneManager?.getEnvironmentManager()?.removeHDR();
  }, [sceneManager]);

  return (
    <div className="editor-content">
      <Space direction="vertical" style={{ width: '100%' }} size="small">
        <Text type="secondary" style={{ fontSize: 12 }}>
          背景设置
        </Text>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>纯色背景</Text>
          <ColorPicker
            value={environment.background}
            onChange={handleBackgroundChange}
            size="small"
            style={{ marginLeft: 8 }}
          />
        </div>

        {environment.hdrUrl && (
          <Button size="small" danger onClick={handleClearHDR}>
            清除 HDR
          </Button>
        )}

        <Divider style={{ margin: '4px 0' }} />

        <Text type="secondary" style={{ fontSize: 12 }}>
          渲染设置
        </Text>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            曝光度: {environment.exposure.toFixed(1)}
          </Text>
          <Slider
            min={0.1}
            max={5}
            step={0.1}
            value={environment.exposure}
            onChange={(v) => handleExposureChange(v)}
          />
        </div>

        <Divider style={{ margin: '4px 0' }} />

        <Text type="secondary" style={{ fontSize: 12 }}>
          场景信息
        </Text>

        <Space direction="vertical" size="small">
          <Text type="secondary" style={{ fontSize: 11 }}>
            模型数量: {models.length}
          </Text>
          <Text type="secondary" style={{ fontSize: 11 }}>
            可见模型: {models.filter((m) => m.visible).length}
          </Text>
          {selectedModelId && (
            <Text type="secondary" style={{ fontSize: 11 }}>
              已选: {models.find((m) => m.id === selectedModelId)?.name}
            </Text>
          )}
        </Space>
      </Space>
    </div>
  );
}
