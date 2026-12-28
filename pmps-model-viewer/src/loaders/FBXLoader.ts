import * as THREE from 'three';
import { FBXLoader as ThreeFBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { IModelLoader } from './IModelLoader';

export class FBXModelLoader implements IModelLoader {
  private loader: ThreeFBXLoader;

  constructor() {
    this.loader = new ThreeFBXLoader();
  }

  async load(source: string | File): Promise<THREE.Object3D> {
    if (typeof source === 'string') {
      const object = await this.loader.loadAsync(source);
      return object;
    } else {
      const url = URL.createObjectURL(source);
      const object = await this.loader.loadAsync(url);
      URL.revokeObjectURL(url);
      return object;
    }
  }

  getSupportedExtensions(): string[] {
    return ['fbx'];
  }
}
