import * as THREE from 'three';
import { IModelLoader } from './IModelLoader';
import { GLTFModelLoader } from './GLTFLoader';
import { FBXModelLoader } from './FBXLoader';
import { OBJModelLoader } from './OBJLoader';
import { STLModelLoader } from './STLLoader';
import { StepModelLoader } from './StepLoader';
import { VisModelLoader } from './VisLoader';
import { ModelFormat } from '@/types';

export class ModelLoaderFactory {
  private loaders: Map<ModelFormat, IModelLoader> = new Map();

  constructor(renderer: THREE.WebGLRenderer) {
    const gltfLoader = new GLTFModelLoader(renderer);
    const fbxLoader = new FBXModelLoader();
    const objLoader = new OBJModelLoader();
    const stlLoader = new STLModelLoader();
    const stepLoader = new StepModelLoader();
    const visLoader = new VisModelLoader();

    this.loaders.set('glb', gltfLoader);
    this.loaders.set('gltf', gltfLoader);
    this.loaders.set('fbx', fbxLoader);
    this.loaders.set('obj', objLoader);
    this.loaders.set('stl', stlLoader);
    this.loaders.set('step', stepLoader);
    this.loaders.set('stp', stepLoader);
    this.loaders.set('vis', visLoader);
    this.loaders.set('vsn', visLoader);
  }

  getLoader(format: ModelFormat): IModelLoader | undefined {
    return this.loaders.get(format);
  }

  getSupportedFormats(): ModelFormat[] {
    return Array.from(this.loaders.keys());
  }

  static getFormatFromFileName(fileName: string): ModelFormat | null {
    const ext = fileName.split('.').pop()?.toLowerCase();
    const validFormats: ModelFormat[] = [
      'glb',
      'gltf',
      'fbx',
      'obj',
      'stl',
      'step',
      'stp',
      'vis',
      'vsn',
    ];
    if (ext && validFormats.includes(ext as ModelFormat)) {
      return ext as ModelFormat;
    }
    return null;
  }
}
