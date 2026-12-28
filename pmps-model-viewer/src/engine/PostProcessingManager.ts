import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { RenderSettings } from '@/types/renderSettings';

/**
 * 屏幕空间后处理管线
 *
 * 链路：RenderPass → GTAO → SSR → Bloom → OutputPass(色调映射) → Outline(选中轮廓) → SMAA
 *
 * 全部为屏幕空间近似，不使用硬件光追（WebGL2 无该 API）。
 * SSR 依赖屏幕空间深度，自遮挡严重的模型会出现反射缺失，属预期行为。
 */
export class PostProcessingManager {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private gtaoPass: GTAOPass;
  private ssrPass: SSRPass | null = null;
  private bloomPass: UnrealBloomPass;
  private outputPass: OutputPass;
  private outlinePass: OutlinePass;
  private smaaPass: SMAAPass;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private settings: RenderSettings;

  /** 模型包围盒最大边长，用于把世界单位参数缩放到模型尺度 */
  private modelScale = 1;
  private ssrAvailable = true;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    settings: RenderSettings
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.settings = settings;

    const size = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();

    // 使用 HalfFloat 目标，保留 HDR 亮度供 Bloom 与色调映射使用
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(size.x, size.y);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.gtaoPass = new GTAOPass(scene, camera, size.x, size.y);
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(size.x, size.y),
      settings.bloom.strength,
      settings.bloom.radius,
      settings.bloom.threshold
    );
    this.composer.addPass(this.bloomPass);

    // OutputPass 负责色调映射与色彩空间转换，必须在 SMAA 之前
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    // 选中轮廓高亮：放在 OutputPass 之后，轮廓颜色不被色调映射压暗
    this.outlinePass = new OutlinePass(
      new THREE.Vector2(size.x, size.y),
      scene,
      camera
    );
    this.outlinePass.edgeStrength = 4.0;
    this.outlinePass.edgeGlow = 0.6;
    this.outlinePass.edgeThickness = 1.6;
    this.outlinePass.visibleEdgeColor.set('#40a9ff');
    this.outlinePass.hiddenEdgeColor.set('#0b3a66');
    this.outlinePass.enabled = false;
    this.composer.addPass(this.outlinePass);

    this.smaaPass = new SMAAPass(size.x, size.y);
    this.composer.addPass(this.smaaPass);

    this.applySettings(settings);
  }

  /** 设置需要轮廓高亮的对象；传空数组即取消高亮 */
  setSelectedObjects(objects: THREE.Object3D[]): void {
    this.outlinePass.selectedObjects = objects;
    this.outlinePass.enabled = objects.length > 0;
  }

  /** 当前是否有选中高亮 */
  hasSelection(): boolean {
    return this.outlinePass.enabled && this.outlinePass.selectedObjects.length > 0;
  }

  /**
   * SSR 需要额外的 beauty/normal/metalness 渲染通道，显存开销较大。
   * 首次启用时才创建，失败则降级为不可用，不影响其余后处理。
   */
  private ensureSSRPass(): void {
    if (this.ssrPass || !this.ssrAvailable) return;

    try {
      const size = this.renderer.getSize(new THREE.Vector2());
      const pass = new SSRPass({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        width: size.x,
        height: size.y,
        // selects 传 null：不做选择性反射，让所有网格都参与
        selects: null,
        groundReflector: null,
      });
      // 插到 GTAO 之后、Bloom 之前
      const gtaoIndex = this.composer.passes.indexOf(this.gtaoPass);
      this.composer.insertPass(pass, gtaoIndex + 1);
      this.ssrPass = pass;
    } catch (error) {
      this.ssrAvailable = false;
      this.ssrPass = null;
      console.warn('[PostProcessing] SSR 初始化失败，已降级关闭', error);
    }
  }

  /** 是否具备 SSR 能力（初始化失败后为 false） */
  isSSRAvailable(): boolean {
    return this.ssrAvailable;
  }

  /** 把配置应用到各 Pass */
  applySettings(settings: RenderSettings): void {
    this.settings = settings;

    // ---- AO ----
    const aoEnabled = settings.postProcessing && settings.ao.enabled;
    this.gtaoPass.enabled = aoEnabled;
    if (aoEnabled) {
      // radius 是世界单位，需按模型尺寸缩放，否则小模型会被整体压暗
      this.gtaoPass.updateGtaoMaterial({
        radius: settings.ao.radius * this.modelScale,
        distanceExponent: settings.ao.distanceExponent,
        thickness: 1.0,
        scale: 1.0,
        samples: settings.ao.samples,
        distanceFallOff: 1.0,
        screenSpaceRadius: false,
      });
      this.gtaoPass.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 4,
        radiusExponent: 1,
        rings: 2,
        samples: settings.ao.samples,
      });
      this.gtaoPass.blendIntensity = settings.ao.intensity;
    }

    // ---- SSR ----
    const ssrEnabled = settings.postProcessing && settings.ssr.enabled;
    if (ssrEnabled) {
      this.ensureSSRPass();
    }
    if (this.ssrPass) {
      this.ssrPass.enabled = ssrEnabled && this.ssrAvailable;
      if (this.ssrPass.enabled) {
        this.ssrPass.opacity = settings.ssr.opacity;
        this.ssrPass.maxDistance = settings.ssr.maxDistance * this.modelScale;
        this.ssrPass.thickness = settings.ssr.thickness * this.modelScale;
      }
    }

    // ---- Bloom ----
    this.bloomPass.enabled = settings.postProcessing && settings.bloom.enabled;
    this.bloomPass.strength = settings.bloom.strength;
    this.bloomPass.radius = settings.bloom.radius;
    this.bloomPass.threshold = settings.bloom.threshold;

    // ---- 抗锯齿 ----
    this.smaaPass.enabled =
      settings.postProcessing && settings.antialias;
  }

  /**
   * 模型尺寸变化时调用，用于缩放世界单位参数
   * @param maxDim 模型包围盒最大边长
   */
  setModelScale(maxDim: number): void {
    if (!Number.isFinite(maxDim) || maxDim <= 0) return;
    // 归一化：把模型缩放到约 10 个单位，参数随之线性缩放
    this.modelScale = Math.max(maxDim / 10, 0.01);
    this.applySettings(this.settings);
  }

  /** 渲染一帧。postProcessing 关闭且无选中高亮时直接走原始光栅化。 */
  render(): void {
    if (!this.settings.postProcessing && !this.hasSelection()) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer.render();
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  setPixelRatio(ratio: number): void {
    this.composer.setPixelRatio(ratio);
  }

  dispose(): void {
    this.gtaoPass.dispose?.();
    this.ssrPass?.dispose?.();
    this.bloomPass.dispose();
    this.outputPass.dispose?.();
    this.outlinePass.dispose();
    this.smaaPass.dispose?.();
    this.composer.dispose();
  }
}
