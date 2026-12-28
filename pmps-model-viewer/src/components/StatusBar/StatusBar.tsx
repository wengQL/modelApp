import { Progress, Typography, Space } from 'antd';
import {
  LoadingOutlined,
  CheckCircleOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { useUIStore, useModelStore } from '@/stores';
import './StatusBar.css';

const { Text } = Typography;

export function StatusBar() {
  const { statusMessage, isLoading, loadingProgress } = useUIStore();
  const models = useModelStore((s) => s.models);

  const visibleModels = models.filter((m) => m.visible).length;
  const totalModels = models.length;

  return (
    <div className="status-bar">
      <Space size={16}>
        <Space size={4}>
          {isLoading ? (
            <LoadingOutlined spin style={{ color: '#1890ff' }} />
          ) : (
            <CheckCircleOutlined style={{ color: '#52c41a' }} />
          )}
          <Text className="status-text">{statusMessage}</Text>
        </Space>
      </Space>

      <Space size={16}>
        {totalModels > 0 && (
          <Text className="status-info">
            模型: {visibleModels}/{totalModels}
          </Text>
        )}
        <Text className="status-info">
          <InfoCircleOutlined style={{ marginRight: 4 }} />
          Three.js + React
        </Text>
      </Space>

      {isLoading && (
        <div className="status-progress">
          <Progress
            percent={loadingProgress}
            size="small"
            showInfo={false}
            strokeColor="#1890ff"
            style={{ width: 120, marginBottom: 0 }}
          />
        </div>
      )}
    </div>
  );
}
