import { useCallback } from 'react';
import {
  Button,
  Select,
  Slider,
  Switch,
  ColorPicker,
  Typography,
  Space,
  Divider,
  Collapse,
  Empty,
} from 'antd';
import {
  PlusOutlined,
  DeleteOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import { useLightStore } from '@/stores';
import { SceneManager } from '@/engine';

const { Text } = Typography;

interface LightEditorProps {
  sceneManager: SceneManager | null;
}

export function LightEditor({ sceneManager }: LightEditorProps) {
  const lights = useLightStore((s) => s.lights);
  const selectedLightId = useLightStore((s) => s.selectedLightId);
  const { selectLight } = useLightStore();

  const handleAddLight = useCallback(() => {
    const lm = sceneManager?.getLightManager();
    if (!lm) return;
    lm.addLight({
      id: `light_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `灯光_${lights.length + 1}`,
      type: 'directional',
      color: '#ffffff',
      intensity: 1.0,
      visible: true,
      position: [5, 10, 5],
      castShadow: true,
    });
  }, [sceneManager, lights.length]);

  const handleRemoveLight = useCallback(
    (id: string) => {
      sceneManager?.getLightManager()?.removeLight(id);
    },
    [sceneManager]
  );

  const handleUpdateLight = useCallback(
    (id: string, updates: Record<string, unknown>) => {
      sceneManager?.getLightManager()?.updateLight(id, updates);
    },
    [sceneManager]
  );

  const handleDuplicateLight = useCallback(
    (id: string) => {
      const store = useLightStore.getState();
      const light = store.lights.find((l) => l.id === id);
      if (light && sceneManager) {
        const lm = sceneManager.getLightManager();
        lm.addLight({
          ...light,
          id: `light_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: `${light.name}_副本`,
          position: [
            light.position[0] + 2,
            light.position[1],
            light.position[2],
          ],
        });
      }
    },
    [sceneManager]
  );

  return (
    <div className="editor-content">
      <Space direction="vertical" style={{ width: '100%' }} size="small">
        <Button
          type="dashed"
          icon={<PlusOutlined />}
          block
          size="small"
          onClick={handleAddLight}
        >
          添加灯光
        </Button>
      </Space>

      <Divider style={{ margin: '8px 0' }} />

      {lights.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="暂无灯光"
          style={{ marginTop: 20 }}
        />
      ) : (
        <Collapse
          size="small"
          accordion
          activeKey={selectedLightId ? [selectedLightId] : []}
          onChange={(keys) => {
            const key = Array.isArray(keys) ? keys[0] : keys;
            selectLight(typeof key === 'string' ? key : null);
          }}
          items={lights.map((light) => ({
            key: light.id,
            label: (
              <Space size={4}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: light.visible ? light.color : '#555',
                    display: 'inline-block',
                    border: '1px solid #444',
                  }}
                />
                <Text style={{ fontSize: 12, color: '#ccc' }}>{light.name}</Text>
              </Space>
            ),
            extra: (
              <Space size={2} onClick={(e) => e.stopPropagation()}>
                <Button
                  type="text"
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => handleDuplicateLight(light.id)}
                />
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => handleRemoveLight(light.id)}
                />
              </Space>
            ),
            children: (
              <Space
                direction="vertical"
                style={{ width: '100%' }}
                size="small"
              >
                <div>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    颜色
                  </Text>
                  <ColorPicker
                    value={light.color}
                    onChange={(_, hex) =>
                      handleUpdateLight(light.id, { color: hex })
                    }
                    size="small"
                    style={{ marginLeft: 8 }}
                  />
                </div>

                <div>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    强度: {light.intensity.toFixed(1)}
                  </Text>
                  <Slider
                    min={0}
                    max={10}
                    step={0.1}
                    value={light.intensity}
                    onChange={(v) =>
                      handleUpdateLight(light.id, { intensity: v })
                    }
                  />
                </div>

                <div>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    位置 X
                  </Text>
                  <Slider
                    min={-50}
                    max={50}
                    step={0.5}
                    value={light.position[0]}
                    onChange={(v) =>
                      handleUpdateLight(light.id, {
                        position: [v, light.position[1], light.position[2]],
                      })
                    }
                  />
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    位置 Y
                  </Text>
                  <Slider
                    min={-50}
                    max={50}
                    step={0.5}
                    value={light.position[1]}
                    onChange={(v) =>
                      handleUpdateLight(light.id, {
                        position: [light.position[0], v, light.position[2]],
                      })
                    }
                  />
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    位置 Z
                  </Text>
                  <Slider
                    min={-50}
                    max={50}
                    step={0.5}
                    value={light.position[2]}
                    onChange={(v) =>
                      handleUpdateLight(light.id, {
                        position: [light.position[0], light.position[1], v],
                      })
                    }
                  />
                </div>

                <Space>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    可见
                  </Text>
                  <Switch
                    size="small"
                    checked={light.visible}
                    onChange={(v) =>
                      handleUpdateLight(light.id, { visible: v })
                    }
                  />
                  {light.type === 'directional' && (
                    <>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        阴影
                      </Text>
                      <Switch
                        size="small"
                        checked={light.castShadow}
                        onChange={(v) =>
                          handleUpdateLight(light.id, { castShadow: v })
                        }
                      />
                    </>
                  )}
                </Space>
              </Space>
            ),
          }))}
        />
      )}
    </div>
  );
}
