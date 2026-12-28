import * as THREE from 'three';
import { IModelLoader } from './IModelLoader';

// 本地资源（public/occt），保证桌面端离线可用
const OCCT_JS_URL = './occt/occt-import-js.js';
const OCCT_WASM_URL = './occt/occt-import-js.wasm';

interface OcctInstance {
  ReadStepFile: (buffer: Uint8Array, params: object | null) => OcctResult;
  ReadBrepFile: (buffer: Uint8Array, params: object | null) => OcctResult;
  ReadIgesFile: (buffer: Uint8Array, params: object | null) => OcctResult;
}

interface OcctMeshData {
  name?: string;
  color?: number[];
  attributes?: {
    position?: { array: Float32Array | number[] };
    normal?: { array: Float32Array | number[] };
  };
  index?: { array: Uint32Array | number[] };
}

interface OcctResult {
  success: boolean;
  meshes?: OcctMeshData[];
}

declare global {
  function occtimportjs(options?: {
    locateFile?: (path: string, scriptDirectory?: string) => string;
  }): Promise<OcctInstance>;
}

let occtInstance: OcctInstance | null = null;
let initPromise: Promise<OcctInstance> | null = null;

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector(`script[data-occt-import]`);
    if (existingScript) {
      resolve();
      return;
    }

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = url;
    script.setAttribute('data-occt-import', 'true');
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error(`加载 occt-import-js 脚本失败: ${url}`));
    document.head.appendChild(script);
  });
}

async function initOcct(): Promise<OcctInstance> {
  if (occtInstance) {
    return occtInstance;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      await loadScript(OCCT_JS_URL);

      // 等待全局函数可用
      if (typeof occtimportjs !== 'function') {
        throw new Error('occt-import-js 脚本加载后全局函数不可用');
      }

      // 显式指定 wasm 位置，避免依赖脚本自推导路径
      occtInstance = await occtimportjs({
        locateFile: (path: string) =>
          path.endsWith('.wasm') ? OCCT_WASM_URL : path,
      });

      if (!occtInstance) {
        throw new Error('occt-import-js 初始化返回空值');
      }

      return occtInstance;
    } catch (error) {
      initPromise = null;
      throw error;
    }
  })();

  return initPromise;
}

export class StepModelLoader implements IModelLoader {
  async load(source: string | File): Promise<THREE.Object3D> {
    let buffer: ArrayBuffer;

    if (typeof source === 'string') {
      const response = await fetch(source);
      if (!response.ok) {
        throw new Error(
          `获取 STEP 文件失败: HTTP ${response.status} ${response.statusText}`
        );
      }
      buffer = await response.arrayBuffer();
    } else {
      buffer = await source.arrayBuffer();
    }

    if (buffer.byteLength === 0) {
      throw new Error('STEP 文件内容为空');
    }

    try {
      const occt = await initOcct();
      const fileBuffer = new Uint8Array(buffer);
      const result = occt.ReadStepFile(fileBuffer, null);

      if (!result) {
        throw new Error('STEP 解析返回空结果');
      }

      if (!result.success) {
        throw new Error(
          'STEP 文件解析失败：OpenCASCADE 返回 success=false，可能是文件格式不被支持或损坏'
        );
      }

      if (!result.meshes || result.meshes.length === 0) {
        throw new Error(
          'STEP 文件解析完成但没有生成网格数据：模型可能不包含可三角化的曲面'
        );
      }

      const group = new THREE.Group();
      group.name = 'STEP_Model';

      for (const meshData of result.meshes) {
        // 几何顶点位置
        const positions = meshData.attributes?.position?.array;
        if (!positions || positions.length === 0) {
          continue;
        }

        const geometry = new THREE.BufferGeometry();

        // 设置顶点
        geometry.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(
            positions instanceof Float32Array
              ? positions
              : new Float32Array(positions),
            3
          )
        );

        // 设置法线
        const normals = meshData.attributes?.normal?.array;
        if (normals && normals.length > 0) {
          geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute(
              normals instanceof Float32Array
                ? normals
                : new Float32Array(normals),
              3
            )
          );
        }

        // 设置索引
        const indices = meshData.index?.array;
        if (indices && indices.length > 0) {
          const idxArr =
            indices instanceof Uint32Array
              ? indices
              : new Uint32Array(indices);
          geometry.setIndex(new THREE.BufferAttribute(idxArr, 1));
        }

        // 顶点颜色（如果有的话）
        const meshColor = meshData.color;
        let color: THREE.Color;
        if (meshColor && meshColor.length >= 3) {
          color = new THREE.Color(
            meshColor[0],
            meshColor[1],
            meshColor[2]
          );
        } else {
          // 不同 mesh 用轻微不同的颜色便于区分
          const hue = Math.random() * 0.1 + 0.55;
          color = new THREE.Color().setHSL(hue, 0.3, 0.6);
        }

        const material = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.4,
          metalness: 0.15,
          side: THREE.DoubleSide,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = meshData.name || 'STEP_Part';
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        group.add(mesh);
      }

      if (group.children.length === 0) {
        throw new Error('STEP 文件已解析但未能创建任何渲染网格');
      }

      return group;
    } catch (error) {
      // 重新抛出以便上层处理
      const message =
        error instanceof Error ? error.message : '未知解析错误';
      throw new Error(`STEP 解析失败: ${message}`);
    }
  }

  getSupportedExtensions(): string[] {
    return ['step', 'stp'];
  }
}
