import { create } from 'zustand';
import * as THREE from 'three';
import { EnvironmentInfo } from '@/types';

interface SceneStoreState {
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  renderer: THREE.WebGLRenderer | null;
  environment: EnvironmentInfo;
  setScene: (scene: THREE.Scene) => void;
  setCamera: (camera: THREE.PerspectiveCamera) => void;
  setRenderer: (renderer: THREE.WebGLRenderer) => void;
  setEnvironment: (env: Partial<EnvironmentInfo>) => void;
  resetScene: () => void;
}

const defaultEnvironment: EnvironmentInfo = {
  hdrUrl: null,
  background: '#1a1a1a',
  exposure: 1.0,
};

export const useSceneStore = create<SceneStoreState>((set) => ({
  scene: null,
  camera: null,
  renderer: null,
  environment: { ...defaultEnvironment },
  setScene: (scene) => set({ scene }),
  setCamera: (camera) => set({ camera }),
  setRenderer: (renderer) => set({ renderer }),
  setEnvironment: (env) =>
    set((state) => ({
      environment: { ...state.environment, ...env },
    })),
  resetScene: () =>
    set({
      scene: null,
      camera: null,
      renderer: null,
      environment: { ...defaultEnvironment },
    }),
}));
