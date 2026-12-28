import * as THREE from 'three';

export type ModelFormat = 'glb' | 'gltf' | 'fbx' | 'obj' | 'stl' | 'step' | 'stp' | 'vis' | 'vsn';

export type LightType = 'directional' | 'point' | 'ambient';

export interface ModelInfo {
  id: string;
  name: string;
  type: ModelFormat;
  visible: boolean;
  object: THREE.Object3D;
}

export interface MaterialInfo {
  id: string;
  name: string;
  color: string;
  metalness: number;
  roughness: number;
  opacity: number;
  emissive: string;
  alphaTest: number;
  side: 'front' | 'back' | 'double';
  wireframe: boolean;
}

export interface LightInfo {
  id: string;
  name: string;
  type: LightType;
  color: string;
  intensity: number;
  visible: boolean;
  position: [number, number, number];
  decay?: number;
  distance?: number;
  castShadow?: boolean;
}

export interface SceneState {
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  renderer: THREE.WebGLRenderer | null;
  controls: unknown;
}

export interface EnvironmentInfo {
  hdrUrl: string | null;
  background: string;
  exposure: number;
}

export interface UIState {
  selectedModelId: string | null;
  selectedMaterialId: string | null;
  selectedLightId: string | null;
  activePanel: 'model' | 'material' | 'light' | 'scene';
  showSceneTree: boolean;
  showPropertyPanel: boolean;
}
