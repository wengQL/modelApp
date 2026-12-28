import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useSceneStore, useUIStore } from '@/stores';

/**
 * 环境管理：背景色、HDR 环境贴图、内置 IBL 环境光
 */
export class EnvironmentManager {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private pmremGenerator: THREE.PMREMGenerator;

  /** 内置 RoomEnvironment 生成的 PMREM，离线可用，不依赖外部 HDR 文件 */
  private builtinEnvMap: THREE.Texture | null = null;
  /** 用户通过 HDR 文件加载的环境贴图 */
  private hdrEnvMap: THREE.Texture | null = null;
  private hdrTexture: THREE.Texture | null = null;

  private iblEnabled = true;
  private iblIntensity = 0.6;
  private showEnvBackground = false;
  private backgroundColor = '#1a1a1a';

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
  }

  /** 生成内置环境贴图（惰性，只生成一次） */
  private ensureBuiltinEnv(): THREE.Texture {
    if (this.builtinEnvMap) return this.builtinEnvMap;
    const roomEnv = new RoomEnvironment();
    this.builtinEnvMap = this.pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    return this.builtinEnvMap;
  }

  /** 按当前状态刷新 scene.environment / background */
  private refresh(): void {
    const activeEnv = this.hdrEnvMap ?? (this.iblEnabled ? this.ensureBuiltinEnv() : null);

    this.scene.environment = activeEnv;
    this.scene.environmentIntensity = activeEnv ? this.iblIntensity : 0;

    // 背景：仅在用户显式要求且存在环境贴图时显示环境，否则用纯色
    if (this.showEnvBackground && activeEnv) {
      this.scene.background = activeEnv;
      this.scene.backgroundIntensity = 1.0;
    } else {
      this.scene.background = new THREE.Color(this.backgroundColor);
    }
  }

  /** 设置纯色背景 */
  setBackground(color: string): void {
    this.backgroundColor = color;
    this.showEnvBackground = false;
    this.refresh();
    useSceneStore.getState().setEnvironment({ background: color });
  }

  /**
   * 开关内置 IBL 环境光
   * 关闭后金属/光滑表面不再有环境反射，观感会明显变平
   */
  setIBLEnabled(enabled: boolean): void {
    this.iblEnabled = enabled;
    this.refresh();
  }

  /** 设置环境光强度 */
  setIBLIntensity(intensity: number): void {
    this.iblIntensity = intensity;
    this.refresh();
  }

  /** 是否把环境贴图作为可见背景 */
  setShowEnvBackground(show: boolean): void {
    this.showEnvBackground = show;
    this.refresh();
  }

  /** 加载用户提供的 HDR/EXR 环境贴图 */
  async loadHDR(url: string): Promise<void> {
    const extension = url.split('.').pop()?.toLowerCase();
    useUIStore.getState().setStatusMessage('正在加载 HDR 环境...');

    try {
      let texture: THREE.Texture;

      if (extension === 'exr') {
        const exrLoader = new EXRLoader();
        texture = await exrLoader.loadAsync(url);
      } else {
        const rgbeLoader = new RGBELoader();
        texture = await rgbeLoader.loadAsync(url);
      }

      const envMap = this.pmremGenerator.fromEquirectangular(texture).texture;

      // 释放旧的 HDR 资源
      this.hdrEnvMap?.dispose();
      this.hdrTexture?.dispose();

      this.hdrEnvMap = envMap;
      this.hdrTexture = texture;
      this.showEnvBackground = true;
      this.refresh();

      useSceneStore.getState().setEnvironment({ hdrUrl: url });
      useUIStore.getState().setStatusMessage('HDR 环境加载完成');
    } catch {
      useUIStore.getState().setStatusMessage('HDR 环境加载失败');
    }
  }

  /** 移除 HDR 环境，回退到内置 IBL + 纯色背景 */
  removeHDR(): void {
    this.hdrEnvMap?.dispose();
    this.hdrTexture?.dispose();
    this.hdrEnvMap = null;
    this.hdrTexture = null;
    this.showEnvBackground = false;
    this.refresh();
    useSceneStore.getState().setEnvironment({
      hdrUrl: null,
      background: this.backgroundColor,
    });
  }

  /** 当前是否有用户 HDR 环境生效 */
  hasHDR(): boolean {
    return this.hdrEnvMap !== null;
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
    useSceneStore.getState().setEnvironment({ exposure });
  }

  dispose(): void {
    this.builtinEnvMap?.dispose();
    this.hdrEnvMap?.dispose();
    this.hdrTexture?.dispose();
    this.pmremGenerator.dispose();
  }
}
