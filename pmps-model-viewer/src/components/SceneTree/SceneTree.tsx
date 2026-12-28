import { useState, useCallback, useEffect, useRef } from 'react';
import { Button, Typography, Tooltip, Empty } from 'antd';
import {
  EyeOutlined,
  EyeInvisibleOutlined,
  ExpandOutlined,
  DeleteOutlined,
  InboxOutlined,
  CaretRightOutlined,
  CaretDownOutlined,
  BlockOutlined,
  GoldOutlined,
} from '@ant-design/icons';
import { useModelStore } from '@/stores';
import { SceneManager } from '@/engine';
import * as THREE from 'three';
import './SceneTree.css';

const { Text } = Typography;

interface SceneTreeProps {
  sceneManager: SceneManager | null;
}

interface TreeNodeData {
  uuid: string;
  name: string;
  type: string;
  visible: boolean;
  children: TreeNodeData[];
}

function buildObjectTree(obj: THREE.Object3D): TreeNodeData {
  return {
    uuid: obj.uuid,
    name: obj.name || obj.type,
    type: obj.type,
    visible: obj.visible,
    children: obj.children.map(buildObjectTree),
  };
}

/** 收集从 root 到目标 uuid 的祖先链（含自身），找不到返回空数组 */
function collectPathUuids(root: THREE.Object3D, targetUuid: string): string[] {
  const path: string[] = [];
  const walk = (node: THREE.Object3D): boolean => {
    path.push(node.uuid);
    if (node.uuid === targetUuid) return true;
    for (const child of node.children) {
      if (walk(child)) return true;
    }
    path.pop();
    return false;
  };
  return walk(root) ? path : [];
}

function getNodeIcon(type: string) {
  if (type === 'Mesh' || type === 'SkinnedMesh') return <GoldOutlined />;
  if (type === 'Group' || type === 'Object3D' || type === 'Scene')
    return <BlockOutlined />;
  return <BlockOutlined />;
}

export function SceneTree({ sceneManager }: SceneTreeProps) {
  const models = useModelStore((s) => s.models);
  const selectedModelId = useModelStore((s) => s.selectedModelId);
  const selectedNodeUuid = useModelStore((s) => s.selectedNodeUuid);
  const selectionSource = useModelStore((s) => s.selectionSource);
  const selectModel = useModelStore((s) => s.selectModel);
  const selectNode = useModelStore((s) => s.selectNode);
  const [expandedModelId, setExpandedModelId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // 结构树子节点的折叠状态（按 uuid 记录），默认全部展开
  const [collapsedUuids, setCollapsedUuids] = useState<Set<string>>(
    () => new Set()
  );
  const contentRef = useRef<HTMLDivElement>(null);

  const handleToggleNodeCollapse = useCallback((uuid: string) => {
    setCollapsedUuids((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) {
        next.delete(uuid);
      } else {
        next.add(uuid);
      }
      return next;
    });
  }, []);

  const handleToggleVisibility = useCallback(
    (id: string, visible: boolean) => {
      sceneManager?.setModelVisibility(id, !visible);
    },
    [sceneManager]
  );

  const handleFocus = useCallback(
    (id: string) => {
      sceneManager?.focusOnModel(id);
    },
    [sceneManager]
  );

  const handleDelete = useCallback(
    (id: string) => {
      sceneManager?.removeModel(id);
      if (expandedModelId === id) {
        setExpandedModelId(null);
      }
    },
    [sceneManager, expandedModelId]
  );

  const handleToggleNodeVisibility = useCallback(
    (modelId: string, nodeUuid: string, visible: boolean) => {
      sceneManager?.setNodeVisibility(modelId, nodeUuid, !visible);
      setRefreshKey((k) => k + 1);
    },
    [sceneManager]
  );

  const handleModelClick = useCallback(
    (modelId: string) => {
      // 场景树点选：选中整个模型并同步三维高亮
      selectModel(modelId, 'tree');
      setExpandedModelId((prev) => (prev === modelId ? null : modelId));
    },
    [selectModel]
  );

  const handleNodeClick = useCallback(
    (modelId: string, nodeUuid: string) => {
      // 场景树点选节点：同步三维高亮
      selectNode(modelId, nodeUuid, 'tree');
    },
    [selectNode]
  );

  // 视口点选 → 场景树联动：展开模型、展开祖先链、滚动到该节点
  useEffect(() => {
    if (selectionSource !== 'viewport' || !selectedModelId) return;

    const model = models.find((m) => m.id === selectedModelId);
    if (!model) return;

    setExpandedModelId(selectedModelId);

    if (selectedNodeUuid) {
      const path = collectPathUuids(model.object, selectedNodeUuid);
      if (path.length > 0) {
        setCollapsedUuids((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const uuid of path) {
            if (next.delete(uuid)) changed = true;
          }
          return changed ? next : prev;
        });
      }
    }

    // 等 DOM 更新后再滚动定位
    const timer = window.setTimeout(() => {
      const container = contentRef.current;
      if (!container) return;
      const selector = selectedNodeUuid
        ? `[data-node-uuid="${selectedNodeUuid}"]`
        : `[data-model-id="${selectedModelId}"]`;
      const target = container.querySelector(selector);
      target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);

    return () => window.clearTimeout(timer);
    // refreshKey 变化（显隐切换）不应重新触发滚动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedModelId, selectedNodeUuid, selectionSource]);

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  };

  const renderTreeNode = (
    node: TreeNodeData,
    modelId: string,
    depth: number
  ) => {
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedUuids.has(node.uuid);
    const isNodeSelected =
      selectedModelId === modelId && selectedNodeUuid === node.uuid;

    return (
      <div key={node.uuid}>
        <div
          className={`tree-node ${depth > 0 ? 'child-node' : ''} ${
            isNodeSelected ? 'selected' : ''
          }`}
          style={{ paddingLeft: 24 + depth * 20 }}
          data-node-uuid={node.uuid}
          onClick={() => handleNodeClick(modelId, node.uuid)}
        >
          {hasChildren ? (
            <span
              className={`tree-node-expander ${
                isCollapsed ? 'is-collapsed' : 'is-expanded'
              }`}
              role="button"
              tabIndex={0}
              title={isCollapsed ? '展开' : '收起'}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleNodeCollapse(node.uuid);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleToggleNodeCollapse(node.uuid);
                }
              }}
            >
              {isCollapsed ? (
                <CaretRightOutlined style={{ fontSize: 10 }} />
              ) : (
                <CaretDownOutlined style={{ fontSize: 10 }} />
              )}
            </span>
          ) : (
            <span className="tree-node-expander-placeholder" />
          )}
          <span className="tree-node-icon">{getNodeIcon(node.type)}</span>
          <Text
            className="tree-node-name"
            style={{
              color: node.visible ? '#d0d0d0' : '#555',
              textDecoration: node.visible ? 'none' : 'line-through',
            }}
          >
            {node.name}
          </Text>
          <Text type="secondary" className="tree-node-type">
            {node.type}
          </Text>
          <span className="tree-node-actions">
            <Tooltip title={node.visible ? '隐藏' : '显示'}>
              <Button
                type="text"
                size="small"
                icon={
                  node.visible ? <EyeOutlined /> : <EyeInvisibleOutlined />
                }
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleNodeVisibility(modelId, node.uuid, node.visible);
                }}
              />
            </Tooltip>
          </span>
        </div>
        {hasChildren &&
          !isCollapsed &&
          node.children.map((child) =>
            renderTreeNode(child, modelId, depth + 1)
          )}
      </div>
    );
  };

  return (
    <div className="scene-tree">
      <div className="scene-tree-header">
        <InboxOutlined style={{ marginRight: 8 }} />
        <Text strong style={{ color: '#e0e0e0' }}>场景树</Text>
        <Text type="secondary" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {models.length} 个模型
        </Text>
      </div>
      <div className="scene-tree-content" ref={contentRef}>
        {models.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无模型"
            style={{ marginTop: 40 }}
          />
        ) : (
          <div className="scene-tree-list">
            {models.map((model) => {
              const isExpanded = expandedModelId === model.id;
              // 选中整个模型，或选中该模型下某个节点，都高亮模型行
              const isSelected = selectedModelId === model.id;
              const objectTree = buildObjectTree(model.object);

              return (
                <div key={model.id}>
                  <div
                    className={`scene-tree-item ${
                      isSelected ? 'selected' : ''
                    }`}
                    data-model-id={model.id}
                    onClick={() => handleModelClick(model.id)}
                  >
                    {/* 第一行：模型名称，独占整行，完整显示 */}
                    <div className="model-title-row">
                      {isExpanded ? (
                        <CaretDownOutlined className="model-expander" />
                      ) : (
                        <CaretRightOutlined className="model-expander" />
                      )}
                      <Text
                        className={`model-name ${
                          model.visible ? '' : 'is-hidden'
                        }`}
                        title={model.name}
                      >
                        {model.name}
                      </Text>
                    </div>

                    {/* 第二行：格式标签 + 功能按钮 */}
                    <div className="model-action-row">
                      <Text type="secondary" className="model-type">
                        {model.type.toUpperCase()}
                      </Text>
                      <span className="model-actions">
                        <Tooltip title={model.visible ? '隐藏' : '显示'}>
                          <Button
                            type="text"
                            size="small"
                            icon={
                              model.visible ? (
                                <EyeOutlined />
                              ) : (
                                <EyeInvisibleOutlined />
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleVisibility(model.id, model.visible);
                            }}
                          />
                        </Tooltip>
                        <Tooltip title="聚焦">
                          <Button
                            type="text"
                            size="small"
                            icon={<ExpandOutlined />}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleFocus(model.id);
                            }}
                          />
                        </Tooltip>
                        <Tooltip title="删除">
                          <Button
                            type="text"
                            size="small"
                            danger
                            icon={<DeleteOutlined />}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(model.id);
                            }}
                          />
                        </Tooltip>
                      </span>
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="model-structure-tree">
                      {objectTree.children.map((child) =>
                        renderTreeNode(child, model.id, 0)
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
