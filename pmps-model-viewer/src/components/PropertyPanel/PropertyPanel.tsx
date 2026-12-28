import { Tabs, Typography } from 'antd';
import {
  BgColorsOutlined,
  BulbOutlined,
  SettingOutlined,
  DatabaseOutlined,
} from '@ant-design/icons';
import { useUIStore } from '@/stores';
import { SceneManager } from '@/engine';
import { ModelInfo } from './ModelInfo';
import { MaterialEditor } from './MaterialEditor';
import { LightEditor } from './LightEditor';
import { SceneEditor } from './SceneEditor';
import './PropertyPanel.css';

const { Text } = Typography;

interface PropertyPanelProps {
  sceneManager: SceneManager | null;
}

export function PropertyPanel({ sceneManager }: PropertyPanelProps) {
  const { activePanel, setActivePanel } = useUIStore();

  const tabItems = [
    {
      key: 'model',
      label: (
        <span>
          <DatabaseOutlined /> 模型
        </span>
      ),
      children: <ModelInfo />,
    },
    {
      key: 'material',
      label: (
        <span>
          <BgColorsOutlined /> 材质
        </span>
      ),
      children: <MaterialEditor sceneManager={sceneManager} />,
    },
    {
      key: 'light',
      label: (
        <span>
          <BulbOutlined /> 灯光
        </span>
      ),
      children: <LightEditor sceneManager={sceneManager} />,
    },
    {
      key: 'scene',
      label: (
        <span>
          <SettingOutlined /> 场景
        </span>
      ),
      children: <SceneEditor sceneManager={sceneManager} />,
    },
  ];

  return (
    <div className="property-panel">
      <div className="property-panel-header">
        <Text strong style={{ color: '#e0e0e0' }}>属性面板</Text>
      </div>
      <Tabs
        activeKey={activePanel}
        onChange={(key) =>
          setActivePanel(key as 'model' | 'material' | 'light' | 'scene')
        }
        items={tabItems}
        size="small"
        className="property-tabs"
      />
    </div>
  );
}
