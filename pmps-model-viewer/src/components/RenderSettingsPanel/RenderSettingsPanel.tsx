import { useCallback, useMemo } from 'react';
import {
  Drawer,
  Switch,
  Slider,
  Divider,
  Button,
  Space,
  Typography,
  Tooltip,
  Select,
  message,
} from 'antd';
import { ReloadOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { useRenderSettingsStore } from '@/stores';
import { RenderSettings } from '@/types/renderSettings';
import './RenderSettingsPanel.css';

const { Text } = Typography;

interface RenderSettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

export function RenderSettingsPanel({ open, onClose }: RenderSettingsPanelProps) {
  const settings = useRenderSettingsStore((s) => s.settings);
  const update = useRenderSettingsStore((s) => s.update);
  const reset = useRenderSettingsStore((s) => s.reset);

  const setField = useCallback(
    <K extends keyof RenderSettings>(key: K, value: RenderSettings[K]) => {
      update((prev) => ({ ...prev, [key]: value }));
    },
    [update]
  );

  const setGroup = useCallback(
    <G extends 'ao' | 'ssr' | 'bloom' | 'ibl' | 'shadow'>(
      group: G,
      patch: Partial<RenderSettings[G]>
    ) => {
      update((prev) => ({
        ...prev,
        [group]: { ...prev[group], ...patch },
      }));
    },
    [update]
  );

  const masterOff = !settings.postProcessing;

  const handleReset = useCallback(() => {
    reset();
    message.success('渲染设置已恢复默认');
  }, [reset]);

  const aoSamplesMarks = useMemo(
    () => ({
      8: '8',
      16: '16',
      24: '24',
      32: '32',
    }),
    []
  );

  return (
    <Drawer
      title="渲染增强"
      placement="right"
      width={340}
      open={open}
      onClose={onClose}
      styles={{ body: { paddingBottom: 24 } }}
      extra={
        <Tooltip title="恢复默认">
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={handleReset}
          />
        </Tooltip>
      }
    >
      <div className="render-settings">
        <div className="rs-section">
          <div className="rs-row">
            <Text strong>启用渲染增强</Text>
            <Switch
              checked={settings.postProcessing}
              onChange={(v) => setField('postProcessing', v)}
            />
          </div>
          <Text type="secondary" className="rs-hint">
            关闭后回退到原始光栅化，用于对比效果
          </Text>
        </div>

        <Divider />

        {/* ---------- 环境光遮蔽 ---------- */}
        <div className={`rs-section ${masterOff || !settings.ao.enabled ? 'rs-dim' : ''}`}>
          <div className="rs-row">
            <Space size={4}>
              <Text strong>环境光遮蔽 AO</Text>
              <Tooltip title="GTAO：让缝隙、凹槽处自然变暗，结构层次更清晰">
                <QuestionCircleOutlined className="rs-help" />
              </Tooltip>
            </Space>
            <Switch
              disabled={masterOff}
              checked={settings.ao.enabled}
              onChange={(v) => setGroup('ao', { enabled: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">强度</Text>
            <Slider
              disabled={masterOff || !settings.ao.enabled}
              min={0}
              max={3}
              step={0.05}
              value={settings.ao.intensity}
              onChange={(v) => setGroup('ao', { intensity: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">范围</Text>
            <Slider
              disabled={masterOff || !settings.ao.enabled}
              min={0.1}
              max={3}
              step={0.05}
              value={settings.ao.radius}
              onChange={(v) => setGroup('ao', { radius: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">采样数</Text>
            <Slider
              disabled={masterOff || !settings.ao.enabled}
              min={8}
              max={32}
              step={8}
              marks={aoSamplesMarks}
              value={settings.ao.samples}
              onChange={(v) => setGroup('ao', { samples: v })}
            />
          </div>
        </div>

        <Divider />

        {/* ---------- 屏幕空间反射 ---------- */}
        <div className={`rs-section ${masterOff || !settings.ssr.enabled ? 'rs-dim' : ''}`}>
          <div className="rs-row">
            <Space size={4}>
              <Text strong>屏幕空间反射 SSR</Text>
              <Tooltip title="屏幕空间近似反射。模型自遮挡严重的区域反射会缺失，这是该技术的固有限制">
                <QuestionCircleOutlined className="rs-help" />
              </Tooltip>
            </Space>
            <Switch
              disabled={masterOff}
              checked={settings.ssr.enabled}
              onChange={(v) => setGroup('ssr', { enabled: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">强度</Text>
            <Slider
              disabled={masterOff || !settings.ssr.enabled}
              min={0}
              max={1}
              step={0.05}
              value={settings.ssr.opacity}
              onChange={(v) => setGroup('ssr', { opacity: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">追踪距离</Text>
            <Slider
              disabled={masterOff || !settings.ssr.enabled}
              min={0.5}
              max={30}
              step={0.5}
              value={settings.ssr.maxDistance}
              onChange={(v) => setGroup('ssr', { maxDistance: v })}
            />
          </div>
        </div>

        <Divider />

        {/* ---------- 泛光 ---------- */}
        <div className={`rs-section ${masterOff || !settings.bloom.enabled ? 'rs-dim' : ''}`}>
          <div className="rs-row">
            <Space size={4}>
              <Text strong>泛光 Bloom</Text>
              <Tooltip title="高亮区域的光晕效果，过强会冲淡细节">
                <QuestionCircleOutlined className="rs-help" />
              </Tooltip>
            </Space>
            <Switch
              disabled={masterOff}
              checked={settings.bloom.enabled}
              onChange={(v) => setGroup('bloom', { enabled: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">强度</Text>
            <Slider
              disabled={masterOff || !settings.bloom.enabled}
              min={0}
              max={1.5}
              step={0.05}
              value={settings.bloom.strength}
              onChange={(v) => setGroup('bloom', { strength: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">阈值</Text>
            <Slider
              disabled={masterOff || !settings.bloom.enabled}
              min={0}
              max={1.5}
              step={0.05}
              value={settings.bloom.threshold}
              onChange={(v) => setGroup('bloom', { threshold: v })}
            />
          </div>
        </div>

        <Divider />

        {/* ---------- 环境光照 ---------- */}
        <div className={`rs-section ${!settings.ibl.enabled ? 'rs-dim' : ''}`}>
          <div className="rs-row">
            <Space size={4}>
              <Text strong>环境光照 IBL</Text>
              <Tooltip title="基于内置环境贴图的全局照明，让金属和光滑表面产生反射。不依赖外部 HDR 文件，断网可用">
                <QuestionCircleOutlined className="rs-help" />
              </Tooltip>
            </Space>
            <Switch
              checked={settings.ibl.enabled}
              onChange={(v) => setGroup('ibl', { enabled: v })}
            />
          </div>

          <div className="rs-slider">
            <Text type="secondary">强度</Text>
            <Slider
              disabled={!settings.ibl.enabled}
              min={0}
              max={2}
              step={0.05}
              value={settings.ibl.intensity}
              onChange={(v) => setGroup('ibl', { intensity: v })}
            />
          </div>

          <div className="rs-row rs-row-sub">
            <Text type="secondary">显示环境背景</Text>
            <Switch
              size="small"
              disabled={!settings.ibl.enabled}
              checked={settings.ibl.showBackground}
              onChange={(v) => setGroup('ibl', { showBackground: v })}
            />
          </div>
        </div>

        <Divider />

        {/* ---------- 阴影与抗锯齿 ---------- */}
        <div className={`rs-section ${!settings.shadow.enabled ? 'rs-dim' : ''}`}>
          <div className="rs-row">
            <Text strong>阴影</Text>
            <Switch
              checked={settings.shadow.enabled}
              onChange={(v) => setGroup('shadow', { enabled: v })}
            />
          </div>

          <div className="rs-row rs-row-sub">
            <Text type="secondary">类型</Text>
            <Select
              size="small"
              style={{ width: 130 }}
              disabled={!settings.shadow.enabled}
              value={settings.shadow.type}
              onChange={(v) => setGroup('shadow', { type: v })}
              options={[
                { label: 'PCF 柔和', value: 'pcfSoft' },
                { label: 'PCF 标准', value: 'pcf' },
                { label: 'VSM', value: 'vsm' },
              ]}
            />
          </div>

          <div className="rs-row rs-row-sub">
            <Text type="secondary">分辨率</Text>
            <Select
              size="small"
              style={{ width: 130 }}
              disabled={!settings.shadow.enabled}
              value={settings.shadow.mapSize}
              onChange={(v) => setGroup('shadow', { mapSize: v })}
              options={[
                { label: '1024', value: 1024 },
                { label: '2048', value: 2048 },
                { label: '4096', value: 4096 },
              ]}
            />
          </div>

          <div className="rs-row rs-row-sub">
            <Space size={4}>
              <Text type="secondary">抗锯齿 SMAA</Text>
              <Tooltip title="后处理链开启时 MSAA 不可用，由 SMAA 兜底">
                <QuestionCircleOutlined className="rs-help" />
              </Tooltip>
            </Space>
            <Switch
              size="small"
              disabled={masterOff}
              checked={settings.antialias}
              onChange={(v) => setField('antialias', v)}
            />
          </div>
        </div>
      </div>
    </Drawer>
  );
}
