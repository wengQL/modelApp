import * as THREE from 'three';

export class RendererManager {
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.render(scene, camera);
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
  }

  setPixelRatio(ratio: number): void {
    this.renderer.setPixelRatio(ratio);
  }

  setToneMapping(toneMapping: THREE.ToneMapping): void {
    this.renderer.toneMapping = toneMapping;
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }
}
