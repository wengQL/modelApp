import { create } from 'zustand';
import {
  DEFAULT_RENDER_SETTINGS,
  loadRenderSettings,
  RenderSettings,
  saveRenderSettings,
} from '@/types/renderSettings';

interface RenderSettingsState {
  settings: RenderSettings;
  /** 更新任意层级的配置并持久化 */
  update: (updater: (prev: RenderSettings) => RenderSettings) => void;
  /** 重置为默认值 */
  reset: () => void;
}

export const useRenderSettingsStore = create<RenderSettingsState>((set, get) => ({
  settings: loadRenderSettings(),

  update: (updater) => {
    const next = updater(structuredClone(get().settings));
    saveRenderSettings(next);
    set({ settings: next });
  },

  reset: () => {
    const next = structuredClone(DEFAULT_RENDER_SETTINGS);
    saveRenderSettings(next);
    set({ settings: next });
  },
}));
