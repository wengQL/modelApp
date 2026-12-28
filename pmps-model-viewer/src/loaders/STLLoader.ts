import * as THREE from 'three';
import { STLLoader as ThreeSTLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { IModelLoader } from './IModelLoader';

export class STLModelLoader implements IModelLoader {
  private loader: ThreeSTLLoader;

  constructor() {
    this.loader = new ThreeSTLLoader();
  }

  async load(source: string | File): Promise<THREE.Object3D> {
    if (typeof source === 'string') {
      const geometry = await this.loader.loadAsync(source);
      const material = new THREE.MeshStandardMaterial({
        color: 0xcccccc,
        roughness: 0.5,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(geometry, material);
      return mesh;
    } else {
      const arrayBuffer = await source.arrayBuffer();
      const geometry = this.loader.parse(arrayBuffer);
      const material = new THREE.MeshStandardMaterial({
        color: 0xcccccc,
        roughness: 0.5,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(geometry, material);
      return mesh;
    }
  }

  getSupportedExtensions(): string[] {
    return ['stl'];
  }
}
