import * as THREE from 'three';

export interface IModelLoader {
  load(source: string | File): Promise<THREE.Object3D>;
  getSupportedExtensions(): string[];
}
