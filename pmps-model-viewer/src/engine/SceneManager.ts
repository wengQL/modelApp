import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ModelLoaderFactory } from '@/loaders';
import { useSceneStore, useModelStore, useUIStore, useRenderSettingsStore } from '@/stores';
import { ModelInfo, ModelFormat } from '@/types';
import { RenderSettings, toShadowMapType } from '@/types/renderSettings';
import { CameraManager } from './CameraManager';
import { LightManager } from './LightManager';
import { EnvironmentManager } from './EnvironmentManager';
import { PostProcessingManager } from './PostProcessingManager';

export class SceneManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private cameraManager: CameraManager;
  private lightManager: LightManager;
  private environmentManager: EnvironmentManager;
  private postProcessing: PostProcessingManager;
  private loaderFactory: ModelLoaderFactory;
  private animationId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private lastWidth = 0;
  private lastHeight = 0;
  private raycaster = new THREE.Raycaster();

  // 存储 three.js 对象引用，用于清理
  private addedLights: THREE.Light[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      45,
      canvas.clientWidth / canvas.clientHeight,
      0.1,
      10000
    );
    this.camera.position.set(10, 8, 15);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // updateStyle=false：显示尺寸由 CSS 的 100% 控制，缓冲区尺寸跟随容器
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.lastWidth = canvas.clientWidth;
    this.lastHeight = canvas.clientHeight;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // 控制器
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 500;

    // 管理器
    this.cameraManager = new CameraManager(this.camera, this.controls);
    this.lightManager = new LightManager(this.scene);
    this.environmentManager = new EnvironmentManager(this.renderer, this.scene);

    // 加载器工厂
    this.loaderFactory = new ModelLoaderFactory(this.renderer);

    // 渲染增强（屏幕空间后处理）
    const settings = useRenderSettingsStore.getState().settings;
    this.postProcessing = new PostProcessingManager(
      this.renderer,
      this.scene,
      this.camera,
      settings
    );
    this.applyRenderSettings(settings);

    // 更新 store
    useSceneStore.getState().setScene(this.scene);
    useSceneStore.getState().setCamera(this.camera);
    useSceneStore.getState().setRenderer(this.renderer);

    // 默认灯光
    this.setupDefaultLights();
    // 默认环境
    this.environmentManager.setBackground('#1a1a1a');

    // 订阅渲染设置变更
    useRenderSettingsStore.subscribe((state) => {
      this.applyRenderSettings(state.settings);
    });

    // 订阅选中状态变更，同步三维轮廓高亮（场景树与视口双向联动）
    useModelStore.subscribe((state, prev) => {
      if (
        state.selectedModelId !== prev.selectedModelId ||
        state.selectedNodeUuid !== prev.selectedNodeUuid
      ) {
        this.syncSelectionHighlight();
      }
    });

    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);

    // 面板显示/隐藏会改变视口容器尺寸，但不会触发 window resize，
    // 因此用 ResizeObserver 监听容器本身，保证三维窗口跟随放大或缩小。
    const parent = canvas.parentElement;
    if (parent && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(parent);
    }

    this.animate = this.animate.bind(this);
  }

  /**
   * 把渲染设置应用到渲染器 / 后处理 / 环境 / 阴影
   */
  applyRenderSettings(settings: RenderSettings): void {
    // 阴影
    this.renderer.shadowMap.enabled = settings.shadow.enabled;
    const shadowType = toShadowMapType(settings.shadow.type);
    if (this.renderer.shadowMap.type !== shadowType) {
      this.renderer.shadowMap.type = shadowType;
      // 阴影类型变化需要重建材质着色器
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m) m.needsUpdate = true;
          }
        }
      });
    }

    // 环境光照
    this.environmentManager.setIBLEnabled(settings.ibl.enabled);
    this.environmentManager.setIBLIntensity(settings.ibl.intensity);
    this.environmentManager.setShowEnvBackground(settings.ibl.showBackground);

    // 后处理
    this.postProcessing.applySettings(settings);

    // 同步阴影贴图分辨率
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.DirectionalLight && obj.castShadow) {
        const mapSize = settings.shadow.mapSize;
        if (obj.shadow.mapSize.x !== mapSize) {
          obj.shadow.mapSize.set(mapSize, mapSize);
          obj.shadow.map?.dispose();
          obj.shadow.map = null;
        }
      }
    });
  }

  private setupDefaultLights(): void {
    // 环境光
    const ambient = this.lightManager.addLight({
      id: 'default_ambient',
      name: '环境光',
      type: 'ambient',
      color: '#ffffff',
      intensity: 0.5,
      visible: true,
      position: [0, 0, 0],
    });

    // 主方向光
    const dirLight = this.lightManager.addLight({
      id: 'default_directional',
      name: '主方向光',
      type: 'directional',
      color: '#ffffff',
      intensity: 1.0,
      visible: true,
      position: [10, 20, 10],
      castShadow: true,
    });

    if (dirLight) {
      const threeLight = this.scene.getObjectByName(
        'default_directional'
      ) as THREE.DirectionalLight | undefined;
      if (threeLight) {
        threeLight.shadow.mapSize.width = 2048;
        threeLight.shadow.mapSize.height = 2048;
        threeLight.shadow.camera.near = 0.5;
        threeLight.shadow.camera.far = 500;
        threeLight.shadow.bias = -0.001;
        threeLight.shadow.normalBias = 0.02;
      }
    }
  }

  /**
   * 按模型包围盒自适应调整阴影相机范围与光源位置
   *
   * 原实现把阴影相机写死为 ±50，模型超过该尺寸时阴影直接失效。
   */
  private fitShadowToObject(object: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(maxDim) || maxDim <= 0) return;

    const dirLight = this.scene.getObjectByName(
      'default_directional'
    ) as THREE.DirectionalLight | undefined;
    if (!dirLight) return;

    const half = maxDim * 0.75;
    const cam = dirLight.shadow.camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = Math.max(maxDim * 0.01, 0.01);
    cam.far = maxDim * 4;
    cam.updateProjectionMatrix();

    // 光源按模型尺度拉开，并指向模型中心
    const lightDist = maxDim * 1.5;
    dirLight.position.set(
      center.x + lightDist * 0.5,
      center.y + lightDist,
      center.z + lightDist * 0.5
    );
    dirLight.target.position.copy(center);
    dirLight.target.updateMatrixWorld();

    // 阴影偏移随尺度缩放，避免大模型出现条纹
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = maxDim * 0.002;
  }

  getScene(): THREE.Scene {
    return this.scene;
  }

  getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  getControls(): OrbitControls {
    return this.controls;
  }

  getLightManager(): LightManager {
    return this.lightManager;
  }

  getEnvironmentManager(): EnvironmentManager {
    return this.environmentManager;
  }

  getPostProcessingManager(): PostProcessingManager {
    return this.postProcessing;
  }

  /**
   * 按当前选中状态刷新轮廓高亮
   *
   * 选中整个模型 → 高亮模型根对象；选中某个节点 → 只高亮该节点子树。
   */
  syncSelectionHighlight(): void {
    const { models, selectedModelId, selectedNodeUuid } =
      useModelStore.getState();

    if (!selectedModelId) {
      this.postProcessing.setSelectedObjects([]);
      return;
    }

    const model = models.find((m) => m.id === selectedModelId);
    if (!model) {
      this.postProcessing.setSelectedObjects([]);
      return;
    }

    if (!selectedNodeUuid) {
      this.postProcessing.setSelectedObjects([model.object]);
      return;
    }

    let target: THREE.Object3D | null = null;
    model.object.traverse((child) => {
      if (!target && child.uuid === selectedNodeUuid) {
        target = child;
      }
    });

    this.postProcessing.setSelectedObjects(target ? [target] : [model.object]);
  }

  /**
   * 屏幕坐标 → 射线拾取
   *
   * 只对已加载的模型做拾取，忽略灯光与辅助对象。
   * @returns 命中的模型、节点 uuid 与世界坐标点；未命中返回 null
   */
  pickAtClientPoint(
    clientX: number,
    clientY: number
  ): {
    modelId: string;
    nodeUuid: string;
    point: THREE.Vector3;
    object: THREE.Object3D;
  } | null {
    const canvas = this.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }

    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );

    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);

    const models = useModelStore.getState().models;
    const roots = models.map((m) => m.object);
    if (roots.length === 0) {
      return null;
    }

    const hits = this.raycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      // 向上回溯到模型根，确认归属；同时跳过被隐藏的节点
      let node: THREE.Object3D | null = hit.object;
      let owner: THREE.Object3D | null = null;
      let hidden = false;
      while (node) {
        if (!node.visible) {
          hidden = true;
          break;
        }
        if (roots.includes(node)) {
          owner = node;
          break;
        }
        node = node.parent;
      }
      if (hidden || !owner) continue;

      const model = models.find((m) => m.object === owner);
      if (!model) continue;

      // 命中模型根自身时按「整个模型」处理
      const nodeUuid =
        hit.object === model.object ? model.object.uuid : hit.object.uuid;

      return {
        modelId: model.id,
        nodeUuid,
        point: hit.point.clone(),
        object: hit.object,
      };
    }

    return null;
  }

  /**
   * 视口右键点选：命中则选中对应节点（联动场景树），未命中则清空选中
   */
  selectAtClientPoint(clientX: number, clientY: number): boolean {
    const hit = this.pickAtClientPoint(clientX, clientY);
    if (!hit) {
      useModelStore.getState().clearSelection();
      return false;
    }

    const model = useModelStore
      .getState()
      .models.find((m) => m.id === hit.modelId);
    // 命中模型根 → 选中整个模型；否则选中具体节点
    if (model && hit.object === model.object) {
      useModelStore.getState().selectModel(hit.modelId, 'viewport');
    } else {
      useModelStore
        .getState()
        .selectNode(hit.modelId, hit.nodeUuid, 'viewport');
    }
    return true;
  }

  /**
   * 视口中键点击：朝鼠标指向的模型位置放大视角
   * @returns 是否命中模型并触发放大
   */
  zoomAtClientPoint(clientX: number, clientY: number): boolean {
    const hit = this.pickAtClientPoint(clientX, clientY);
    if (!hit) {
      return false;
    }
    this.cameraManager.zoomToPoint(hit.point, 0.45);
    return true;
  }

  async loadModel(
    file: File,
    onProgress?: (progress: number) => void
  ): Promise<ModelInfo | null> {
    return this.loadModelSource(file, file.name, file.size, onProgress);
  }

  async loadModelFromUrl(
    url: string,
    name: string,
    size?: number
  ): Promise<ModelInfo | null> {
    return this.loadModelSource(url, name, size);
  }

  private async loadModelSource(
    source: string | File,
    name: string,
    size?: number,
    onProgress?: (progress: number) => void
  ): Promise<ModelInfo | null> {
    const format = ModelLoaderFactory.getFormatFromFileName(name);
    if (!format) {
      useUIStore.getState().setStatusMessage(
        `不支持的文件格式: ${name}`
      );
      return null;
    }

    const loader = this.loaderFactory.getLoader(format);
    if (!loader) {
      useUIStore.getState().setStatusMessage(
        `没有找到对应的加载器: ${format}`
      );
      return null;
    }

    const store = useUIStore.getState();
    store.setLoading(true, 0);
    store.setStatusMessage(`正在加载: ${name}`);

    if (onProgress) onProgress(0);
    if (source instanceof File && source.size > 1024 * 50) {
      const reader = new FileReader();
      const readPromise = new Promise<void>((resolve) => {
        reader.onload = () => {
          if (onProgress) onProgress(1);
          resolve();
        };
        reader.readAsArrayBuffer(source);
      });
      await readPromise;
    }

    try {
      const object = await loader.load(source);

      const box = new THREE.Box3().setFromObject(object);
      const center = new THREE.Vector3();
      box.getCenter(center);
      object.position.set(-center.x, -center.y, -center.z);

      const centeredBox = new THREE.Box3().setFromObject(object);
      const centeredCenter = new THREE.Vector3();
      centeredBox.getCenter(centeredCenter);
      const size = new THREE.Vector3();
      centeredBox.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z);
      this.cameraManager.focusOn(centeredCenter, maxDim, true);
      this.cameraManager.setDefaultPosition(this.camera.position, this.controls.target);

      // 按模型尺寸自适应阴影范围与后处理的世界单位参数
      this.fitShadowToObject(object);
      this.postProcessing.setModelScale(maxDim);

      object.name = name;
      this.scene.add(object);

      const modelInfo: ModelInfo = {
        id: `model_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name,
        type: format,
        visible: true,
        object,
      };

      useModelStore.getState().addModel(modelInfo);
      store.setLoading(false, 100);
      const sizeText = typeof size === 'number'
        ? ` (${(size / 1024 / 1024).toFixed(1)}MB)`
        : '';
      store.setStatusMessage(`加载完成: ${name}${sizeText}`);

      // 提取材质信息
      this.extractMaterials(object, modelInfo.id);

      return modelInfo;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '未知错误';
      console.error(`[SceneManager] 加载失败: ${name}`, error);
      store.setLoading(false);
      store.setStatusMessage(`加载失败: ${msg}`);
      return null;
    }
  }

  private extractMaterials(
    object: THREE.Object3D,
    _modelId: string
  ): void {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const material = child.material as THREE.MeshStandardMaterial;
        if (material) {
          // 材质信息可用于后续扩展
        }
      }
    });
  }

  setModelVisibility(id: string, visible: boolean): void {
    const model = useModelStore.getState().models.find((m) => m.id === id);
    if (model) {
      model.object.visible = visible;
      useModelStore.getState().setModelVisibility(id, visible);
    }
  }

  setNodeVisibility(modelId: string, nodeUuid: string, visible: boolean): void {
    const model = useModelStore.getState().models.find((m) => m.id === modelId);
    if (model) {
      let changed = false;
      model.object.traverse((child) => {
        if (child.uuid === nodeUuid && child.visible !== visible) {
          child.visible = visible;
          changed = true;
        }
      });
      // 节点可见性直接改在 three 对象上，store 感知不到，
      // 通知依赖「可见网格数」的界面重算
      if (changed) {
        useModelStore.getState().bumpVisibility();
      }
    }
  }

  removeModel(id: string): void {
    const model = useModelStore.getState().models.find((m) => m.id === id);
    if (model) {
      this.scene.remove(model.object);
      this.disposeObject(model.object);
      useModelStore.getState().removeModel(id);
      useUIStore.getState().setStatusMessage(`已移除: ${model.name}`);
    }
  }

  focusOnModel(id: string): void {
    const model = useModelStore.getState().models.find((m) => m.id === id);
    if (model) {
      const box = new THREE.Box3().setFromObject(model.object);
      const center = new THREE.Vector3();
      box.getCenter(center);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z);

      this.cameraManager.focusOn(center, maxDim);
    }
  }

  resetCamera(): void {
    this.cameraManager.reset();
  }

  animate(): void {
    this.animationId = requestAnimationFrame(this.animate);
    this.controls.update();
    this.postProcessing.render();
  }

  start(): void {
    if (this.animationId === null) {
      this.animate();
    }
  }

  stop(): void {
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const parent = canvas.parentElement;
    if (parent) {
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      if (width <= 0 || height <= 0) {
        return;
      }
      if (width === this.lastWidth && height === this.lastHeight) {
        return;
      }
      this.lastWidth = width;
      this.lastHeight = height;
      // updateStyle=false：显示尺寸交给 CSS（100%），避免内联像素值把画布钉死
      this.renderer.setSize(width, height, false);
      this.postProcessing.setSize(width, height);
      (this.camera as THREE.PerspectiveCamera).aspect = width / height;
      (this.camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.resize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls.dispose();

    // 清理灯光
    for (const light of this.addedLights) {
      this.scene.remove(light);
    }
    this.addedLights = [];

    // 清理模型
    const models = useModelStore.getState().models;
    for (const model of models) {
      this.disposeObject(model.object);
    }
    useModelStore.getState().clearModels();

    this.postProcessing.dispose();
    this.environmentManager.dispose();
    this.renderer.dispose();
    useSceneStore.getState().resetScene();
  }

  private disposeObject(object: THREE.Object3D): void {
    const disposeMaterial = (material: THREE.Material): void => {
      const materialWithTextures = material as THREE.Material & {
        map?: THREE.Texture | null;
        normalMap?: THREE.Texture | null;
        roughnessMap?: THREE.Texture | null;
        metalnessMap?: THREE.Texture | null;
        emissiveMap?: THREE.Texture | null;
        aoMap?: THREE.Texture | null;
        alphaMap?: THREE.Texture | null;
      };

      materialWithTextures.map?.dispose();
      materialWithTextures.normalMap?.dispose();
      materialWithTextures.roughnessMap?.dispose();
      materialWithTextures.metalnessMap?.dispose();
      materialWithTextures.emissiveMap?.dispose();
      materialWithTextures.aoMap?.dispose();
      materialWithTextures.alphaMap?.dispose();
      material.dispose();
    };

    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach(disposeMaterial);
        } else {
          disposeMaterial(child.material);
        }
      }
    });
  }
}
