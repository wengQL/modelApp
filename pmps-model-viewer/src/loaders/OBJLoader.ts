import * as THREE from 'three';
import { OBJLoader as ThreeOBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { IModelLoader } from './IModelLoader';

export class OBJModelLoader implements IModelLoader {
  private loader: ThreeOBJLoader;

  constructor() {
    this.loader = new ThreeOBJLoader();
  }

  async load(source: string | File): Promise<THREE.Object3D> {
    if (typeof source === 'string') {
      const object = await this.loader.loadAsync(source);
      return object;
    } else {
      const text = await source.text();
      const object = this.loader.parse(text);
      return object;
    }
  }

  getSupportedExtensions(): string[] {
    return ['obj'];
  }
}
