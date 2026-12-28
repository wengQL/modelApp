import { useMemo } from 'react';
import { Typography, Empty, Tooltip, Divider } from 'antd';
import { useModelStore } from '@/stores';
import {
  computeMeshStats,
  countVisibleMeshes,
  formatCount,
  formatMeasure,
  MeshStats,
} from '@/utils/meshStats';
import * as THREE from 'three';
import './ModelInfo.css';

const { Text } = Typography;

interface StatRowProps {
  label: string;
  value: string;
  hint?: string;
  muted?: boolean;
}

function StatRow({ label, value, hint, muted }: StatRowProps) {
  const row = (
    <div className={`mesh-stat-row${muted ? ' is-muted' : ''}`}>
      <span className="mesh-stat-label">{label}</span>
      <span className="mesh-stat-value">{value}</span>
    </div>
  );
  return hint ? (
    <Tooltip title={hint} placement="left">
      {row}
    </Tooltip>
  ) : (
    row
  );
}

/** 统计结果的分区展示 */
function StatsBlock({
  stats,
  visibleMeshCount,
}: {
  stats: MeshStats;
  visibleMeshCount: number;
}) {
  return (
    <>
      <div className="mesh-stat-group">
        <Text type="secondary" className="mesh-stat-title">
          几何
        </Text>
        <StatRow label="网格数" value={formatCount(stats.meshCount)} />
        <StatRow
          label="顶点数"
          value={formatCount(stats.vertexCount)}
          hint="所有网格的顶点属性总数（position.count）"
        />
        <StatRow
          label="三角面数"
          value={formatCount(stats.triangleCount)}
          hint="有索引时按 index.count/3，否则按顶点数/3"
        />
        <StatRow
          label="边数"
          value={
            stats.edgeCount !== null ? formatCount(stats.edgeCount) : '未计算'
          }
          hint="按索引缓冲去重后的唯一边数"
          muted={stats.edgeCount === null}
        />
      </div>

      <Divider style={{ margin: '8px 0' }} />

      <div className="mesh-stat-group">
        <Text type="secondary" className="mesh-stat-title">
          尺寸
        </Text>
        <StatRow
          label="包围盒 X"
          value={formatMeasure(stats.bboxSize.x)}
          hint="世界坐标下的包围盒边长"
        />
        <StatRow label="包围盒 Y" value={formatMeasure(stats.bboxSize.y)} />
        <StatRow label="包围盒 Z" value={formatMeasure(stats.bboxSize.z)} />
        <StatRow
          label="对角线"
          value={formatMeasure(stats.bboxDiagonal)}
          hint="包围盒对角线长度"
        />
        <StatRow
          label="表面积"
          value={
            stats.surfaceArea !== null ? formatMeasure(stats.surfaceArea) : '未计算'
          }
          hint="所有三角面面积之和（世界单位²）"
          muted={stats.surfaceArea === null}
        />
        <StatRow
          label="体积"
          value={stats.volume !== null ? formatMeasure(stats.volume) : '未计算'}
          hint="有符号体积累加的绝对值（世界单位³），仅对封闭网格有意义，开口部件数值不可靠"
          muted={stats.volume === null}
        />
      </div>

      <Divider style={{ margin: '8px 0' }} />

      <div className="mesh-stat-group">
        <Text type="secondary" className="mesh-stat-title">
          结构
        </Text>
        <StatRow label="节点数" value={formatCount(stats.nodeCount)} />
        <StatRow
          label="层级深度"
          value={formatCount(stats.maxDepth)}
          hint="根节点为 0"
        />
        <StatRow
          label="材质数"
          value={formatCount(stats.materialCount)}
          hint="按 uuid 去重"
        />
        <StatRow
          label="贴图数"
          value={formatCount(stats.textureCount)}
          hint="按 uuid 去重，含颜色/法线/粗糙度等各通道"
        />
        <StatRow
          label="可见网格"
          value={`${formatCount(visibleMeshCount)} / ${formatCount(
            stats.meshCount
          )}`}
          hint="自身与所有祖先都可见的网格数"
        />
        {stats.groupCount > 0 && (
          <StatRow
            label="几何分组"
            value={formatCount(stats.groupCount)}
            hint="geometry.groups 数量"
          />
        )}
        {stats.skinnedMeshCount > 0 && (
          <StatRow
            label="骨骼网格"
            value={formatCount(stats.skinnedMeshCount)}
          />
        )}
      </div>
    </>
  );
}

export function ModelInfo() {
  const models = useModelStore((s) => s.models);
  const selectedModelId = useModelStore((s) => s.selectedModelId);
  const selectedNodeUuid = useModelStore((s) => s.selectedNodeUuid);
  const visibilityVersion = useModelStore((s) => s.visibilityVersion);
  const selectModel = useModelStore((s) => s.selectModel);

  // 解析当前选中对象：节点优先，回退到整个模型
  const target = useMemo(() => {
    if (!selectedModelId) return null;
    const model = models.find((m) => m.id === selectedModelId);
    if (!model) return null;

    if (!selectedNodeUuid) {
      return {
        object: model.object,
        title: model.name,
        subtitle: `整个模型 · ${model.type.toUpperCase()}`,
        isNode: false,
      };
    }

    let found: THREE.Object3D | null = null;
    model.object.traverse((child) => {
      if (!found && child.uuid === selectedNodeUuid) found = child;
    });
    if (!found) {
      return {
        object: model.object,
        title: model.name,
        subtitle: `整个模型 · ${model.type.toUpperCase()}`,
        isNode: false,
      };
    }

    const node = found as THREE.Object3D;
    return {
      object: node,
      title: node.name || node.type,
      subtitle: `节点 · 所属 ${model.name}`,
      isNode: true,
    };
  }, [models, selectedModelId, selectedNodeUuid]);

  const stats = useMemo(
    () => (target ? computeMeshStats(target.object) : null),
    [target]
  );

  // 可见网格数单独算：节点显隐变化时只刷这一项，不必重算边数/表面积/体积
  const visibleMeshCount = useMemo(
    () => (target ? countVisibleMeshes(target.object) : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target, visibilityVersion]
  );

  // 未选中时的模型总览：只算基础统计，避免大模型卡顿
  const overview = useMemo(
    () =>
      models.map((model) => ({
        id: model.id,
        name: model.name,
        type: model.type,
        visible: model.visible,
        stats: computeMeshStats(model.object, { exact: false }),
      })),
    [models]
  );

  const sceneTotals = useMemo(() => {
    return overview.reduce(
      (acc, item) => {
        acc.mesh += item.stats.meshCount;
        acc.vertex += item.stats.vertexCount;
        acc.triangle += item.stats.triangleCount;
        return acc;
      },
      { mesh: 0, vertex: 0, triangle: 0 }
    );
  }, [overview]);

  if (models.length === 0) {
    return (
      <div className="editor-content">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="尚未加载模型"
          style={{ marginTop: 32 }}
        />
      </div>
    );
  }

  if (!target || !stats) {
    return (
      <div className="editor-content">
        <div className="mesh-info-header">
          <Text className="mesh-info-title">场景汇总</Text>
          <Text type="secondary" className="mesh-info-subtitle">
            {models.length} 个模型 · 右键单击模型查看单件详情
          </Text>
        </div>

        <div className="mesh-stat-group">
          <StatRow label="网格总数" value={formatCount(sceneTotals.mesh)} />
          <StatRow label="顶点总数" value={formatCount(sceneTotals.vertex)} />
          <StatRow label="三角面总数" value={formatCount(sceneTotals.triangle)} />
        </div>

        <Divider style={{ margin: '8px 0' }} />

        <Text type="secondary" className="mesh-stat-title">
          已加载模型
        </Text>
        <div className="mesh-overview-list">
          {overview.map((item) => (
            <div
              key={item.id}
              className={`mesh-overview-item${item.visible ? '' : ' is-hidden'}`}
              onClick={() => selectModel(item.id, 'tree')}
              title="点击选中该模型"
            >
              <div className="mesh-overview-name">{item.name}</div>
              <div className="mesh-overview-meta">
                <span>{item.type.toUpperCase()}</span>
                <span>{formatCount(item.stats.meshCount)} 网格</span>
                <span>{formatCount(item.stats.vertexCount)} 顶点</span>
                <span>{formatCount(item.stats.triangleCount)} 面</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="editor-content">
      <div className="mesh-info-header">
        <Text className="mesh-info-title" title={target.title}>
          {target.title}
        </Text>
        <Text type="secondary" className="mesh-info-subtitle" title={target.subtitle}>
          {target.subtitle}
        </Text>
      </div>

      {stats.exactSkipped && (
        <Text type="warning" className="mesh-info-notice">
          数据量较大，边数 / 表面积 / 体积未计算
        </Text>
      )}

      <StatsBlock stats={stats} visibleMeshCount={visibleMeshCount} />
    </div>
  );
}
