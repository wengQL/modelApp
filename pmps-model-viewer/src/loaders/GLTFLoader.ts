import * as THREE from 'three';
import { GLTFLoader as ThreeGLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { IModelLoader } from './IModelLoader';

export class GLTFModelLoader implements IModelLoader {
  private loader: ThreeGLTFLoader;

  constructor(renderer: THREE.WebGLRenderer) {
    this.loader = new ThreeGLTFLoader();

    // 解码器使用本地资源（public/draco、public/basis），保证桌面端离线可用
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    this.loader.setDRACOLoader(dracoLoader);

    this.loader.setMeshoptDecoder(MeshoptDecoder);

    const ktx2Loader = new KTX2Loader();
    ktx2Loader.setTranscoderPath('./basis/');
    ktx2Loader.detectSupport(renderer);
    this.loader.setKTX2Loader(ktx2Loader);
  }

  async load(source: string | File): Promise<THREE.Object3D> {
    if (typeof source === 'string') {
      const gltf = await this.loader.loadAsync(source);
      return gltf.scene;
    } else {
      const url = URL.createObjectURL(source);
      const gltf = await this.loader.loadAsync(url);
      URL.revokeObjectURL(url);
      return gltf.scene;
    }
  }

  getSupportedExtensions(): string[] {
    return ['glb', 'gltf'];
  }
}
