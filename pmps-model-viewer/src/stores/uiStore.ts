import { create } from 'zustand';

interface UIStoreState {
  activePanel: 'model' | 'material' | 'light' | 'scene';
  showSceneTree: boolean;
  showPropertyPanel: boolean;
  statusMessage: string;
  isLoading: boolean;
  loadingProgress: number;
  setActivePanel: (panel: 'model' | 'material' | 'light' | 'scene') => void;
  toggleSceneTree: () => void;
  togglePropertyPanel: () => void;
  setStatusMessage: (msg: string) => void;
  setLoading: (loading: boolean, progress?: number) => void;
}

export const useUIStore = create<UIStoreState>((set) => ({
  activePanel: 'model',
  showSceneTree: true,
  showPropertyPanel: true,
  statusMessage: '就绪',
  isLoading: false,
  loadingProgress: 0,
  setActivePanel: (panel: 'model' | 'material' | 'light' | 'scene') =>
    set({ activePanel: panel }),
  toggleSceneTree: () =>
    set((state) => ({ showSceneTree: !state.showSceneTree })),
  togglePropertyPanel: () =>
    set((state) => ({ showPropertyPanel: !state.showPropertyPanel })),
  setStatusMessage: (msg) => set({ statusMessage: msg }),
  setLoading: (loading, progress = 0) =>
    set({ isLoading: loading, loadingProgress: progress }),
}));
