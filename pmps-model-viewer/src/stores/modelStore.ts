import { create } from 'zustand';
import { ModelInfo } from '@/types';

/** 选中来源：用于区分「视口点选」与「场景树点选」，避免互相触发滚动/展开 */
export type SelectionSource = 'viewport' | 'tree' | null;

interface ModelStoreState {
  models: ModelInfo[];
  selectedModelId: string | null;
  /** 选中的结构树节点 uuid；为 null 表示选中整个模型 */
  selectedNodeUuid: string | null;
  /** 最近一次选中是由哪里发起的 */
  selectionSource: SelectionSource;
  /**
   * 节点显隐变更计数。
   * 节点可见性是直接改在 three 对象上的，不经过 store，
   * 依赖「可见网格数」的界面靠这个计数感知变化并重算。
   */
  visibilityVersion: number;
  addModel: (model: ModelInfo) => void;
  removeModel: (id: string) => void;
  setModelVisibility: (id: string, visible: boolean) => void;
  /** 节点显隐变化后调用，触发依赖可见性的界面刷新 */
  bumpVisibility: () => void;
  /** 选中整个模型（清空节点选中） */
  selectModel: (id: string | null, source?: SelectionSource) => void;
  /** 选中模型内的某个节点；nodeUuid 为 null 等价于选中整个模型 */
  selectNode: (
    modelId: string | null,
    nodeUuid: string | null,
    source?: SelectionSource
  ) => void;
  /** 清空全部选中 */
  clearSelection: () => void;
  clearModels: () => void;
  updateModelObject: (id: string, object: ModelInfo['object']) => void;
}

export const useModelStore = create<ModelStoreState>((set) => ({
  models: [],
  selectedModelId: null,
  selectedNodeUuid: null,
  selectionSource: null,
  visibilityVersion: 0,
  addModel: (model) =>
    set((state) => ({ models: [...state.models, model] })),
  removeModel: (id) =>
    set((state) => ({
      models: state.models.filter((m) => m.id !== id),
      selectedModelId:
        state.selectedModelId === id ? null : state.selectedModelId,
      selectedNodeUuid:
        state.selectedModelId === id ? null : state.selectedNodeUuid,
      selectionSource:
        state.selectedModelId === id ? null : state.selectionSource,
    })),
  setModelVisibility: (id, visible) =>
    set((state) => ({
      models: state.models.map((m) =>
        m.id === id ? { ...m, visible } : m
      ),
      visibilityVersion: state.visibilityVersion + 1,
    })),
  bumpVisibility: () =>
    set((state) => ({ visibilityVersion: state.visibilityVersion + 1 })),
  selectModel: (id, source = null) =>
    set({ selectedModelId: id, selectedNodeUuid: null, selectionSource: source }),
  selectNode: (modelId, nodeUuid, source = null) =>
    set({
      selectedModelId: modelId,
      selectedNodeUuid: nodeUuid,
      selectionSource: source,
    }),
  clearSelection: () =>
    set({ selectedModelId: null, selectedNodeUuid: null, selectionSource: null }),
  clearModels: () =>
    set({
      models: [],
      selectedModelId: null,
      selectedNodeUuid: null,
      selectionSource: null,
    }),
  updateModelObject: (id, object) =>
    set((state) => ({
      models: state.models.map((m) =>
        m.id === id ? { ...m, object } : m
      ),
    })),
}));
