import * as THREE from 'three';

/**
 * 三维模型网格属性统计
 *
 * 用于属性面板展示「顶点数 / 网格数 / 三角面数」等几何指标。
 * 统计只看几何数据本身，与节点显隐无关（隐藏的部件也算在内）。
 */

/** 超过该三角形数就放弃精确的边数 / 表面积 / 体积计算，避免卡界面 */
const MAX_EXACT_TRIANGLES = 2_000_000;

/** 边键要求顶点数小于 2^26，保证 a * 2^26 + b 不超出 Number 安全整数范围 */
const MAX_VERTICES_FOR_EDGE_KEY = 2 ** 26;

export interface MeshStats {
  /** 网格（Mesh）数量 */
  meshCount: number;
  /** 可见网格数量 */
  visibleMeshCount: number;
  /** 顶点总数 */
  vertexCount: number;
  /** 三角面总数 */
  triangleCount: number;
  /** 边数；精确计算失败时为 null */
  edgeCount: number | null;
  /** 表面积（世界单位²）；精确计算失败时为 null */
  surfaceArea: number | null;
  /** 体积（世界单位³）；仅封闭网格有意义；精确计算失败时为 null */
  volume: number | null;
  /** 场景节点（Object3D）总数 */
  nodeCount: number;
  /** 节点层级最大深度（根为 0） */
  maxDepth: number;
  /** 唯一材质数量 */
  materialCount: number;
  /** 唯一贴图数量 */
  textureCount: number;
  /** 几何分组（geometry.groups）总数 */
  groupCount: number;
  /** 骨骼网格数量 */
  skinnedMeshCount: number;
  /** 带索引缓冲的几何体数量 */
  indexedGeometryCount: number;
  /** 包围盒尺寸（世界单位） */
  bboxSize: { x: number; y: number; z: number };
  /** 包围盒对角线长度 */
  bboxDiagonal: number;
  /** 是否因数据量过大跳过了精确计算 */
  exactSkipped: boolean;
}

/** 需要统计的贴图通道 */
const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'specularMap',
  'envMap',
  'lightMap',
] as const;

function edgeKey(a: number, b: number): number {
  return a < b ? a * MAX_VERTICES_FOR_EDGE_KEY + b : b * MAX_VERTICES_FOR_EDGE_KEY + a;
}

/** 遍历收集材质与贴图 */
function collectMaterials(
  object: THREE.Object3D,
  materials: Set<string>,
  textures: Set<string>
): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of list) {
      if (!mat) continue;
      materials.add(mat.uuid);
      const record = mat as unknown as Record<string, unknown>;
      for (const key of TEXTURE_KEYS) {
        const tex = record[key];
        if (tex && (tex as THREE.Texture).isTexture) {
          textures.add((tex as THREE.Texture).uuid);
        }
      }
    }
  });
}

/**
 * 统计一个对象子树的几何信息
 * @param root 统计起点（模型根对象或某个选中节点）
 * @param options.exact 是否计算边数 / 表面积 / 体积（大数据量时可关掉以免卡顿）
 */
export function computeMeshStats(
  root: THREE.Object3D,
  options: { exact?: boolean } = {}
): MeshStats {
  const wantExact = options.exact !== false;
  let meshCount = 0;
  let visibleMeshCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;
  let nodeCount = 0;
  let maxDepth = 0;
  let groupCount = 0;
  let skinnedMeshCount = 0;
  let indexedGeometryCount = 0;

  const box = new THREE.Box3();
  const materials = new Set<string>();
  const textures = new Set<string>();

  // 收集需要精确计算的几何体（连同世界矩阵，保证表面积/体积按实际尺寸算）
  const geometries: Array<{
    geometry: THREE.BufferGeometry;
    matrix: THREE.Matrix4;
  }> = [];

  const walk = (node: THREE.Object3D, depth: number): void => {
    nodeCount++;
    if (depth > maxDepth) maxDepth = depth;

    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      meshCount++;
      if (isEffectivelyVisible(mesh)) visibleMeshCount++;

      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) skinnedMeshCount++;

      const geometry = mesh.geometry;
      if (geometry) {
        const position = geometry.attributes.position;
        if (position) {
          vertexCount += position.count;
          const index = geometry.index;
          const tris = index
            ? Math.floor(index.count / 3)
            : Math.floor(position.count / 3);
          triangleCount += tris;
          if (index) indexedGeometryCount++;
        }
        if (geometry.groups && geometry.groups.length > 0) {
          groupCount += geometry.groups.length;
        }
        geometries.push({ geometry, matrix: mesh.matrixWorld });
      }
    }

    for (const child of node.children) {
      walk(child, depth + 1);
    }
  };

  root.updateMatrixWorld(true);
  walk(root, 0);
  box.setFromObject(root);
  collectMaterials(root, materials, textures);

  const size = box.getSize(new THREE.Vector3());
  const diagonal = size.length();

  // ---- 精确计算：边数 / 表面积 / 体积 ----
  let edgeCount: number | null = null;
  let surfaceArea: number | null = null;
  let volume: number | null = null;
  let exactSkipped = false;

  if (!wantExact) {
    exactSkipped = true;
  } else if (triangleCount > MAX_EXACT_TRIANGLES) {
    exactSkipped = true;
  } else if (triangleCount > 0) {
    let area = 0;
    let vol = 0;
    let canKeyEdges = true;

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const cross = new THREE.Vector3();

    // 边必须按几何体分别去重：不同几何体的顶点索引各自从 0 开始，
    // 混在一起去重会把两个网格的同号顶点对误判成同一条边。
    let totalEdges = 0;
    let edgeKeys: number[] = [];

    for (const { geometry, matrix } of geometries) {
      const position = geometry.attributes.position;
      if (!position) continue;
      const index = geometry.index;
      const vertexTotal = position.count;
      if (vertexTotal >= MAX_VERTICES_FOR_EDGE_KEY) canKeyEdges = false;

      const triTotal = index
        ? Math.floor(index.count / 3)
        : Math.floor(vertexTotal / 3);

      edgeKeys = [];

      for (let t = 0; t < triTotal; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        if (canKeyEdges) {
          edgeKeys.push(edgeKey(i0, i1));
          edgeKeys.push(edgeKey(i1, i2));
          edgeKeys.push(edgeKey(i2, i0));
        }

        // 变换到世界坐标后再算，缩放过的模型结果才准
        a.fromBufferAttribute(position, i0).applyMatrix4(matrix);
        b.fromBufferAttribute(position, i1).applyMatrix4(matrix);
        c.fromBufferAttribute(position, i2).applyMatrix4(matrix);
        ab.subVectors(b, a);
        ac.subVectors(c, a);
        cross.crossVectors(ab, ac);
        area += cross.length() * 0.5;
        // 有符号体积（散度定理），仅封闭网格收敛到真实体积
        vol += a.dot(cross) / 6;
      }

      if (canKeyEdges && edgeKeys.length > 0) {
        edgeKeys.sort((x, y) => x - y);
        let prev = -1;
        for (const key of edgeKeys) {
          if (key !== prev) {
            totalEdges++;
            prev = key;
          }
        }
      }
    }

    if (canKeyEdges) {
      edgeCount = totalEdges;
    }

    surfaceArea = area;
    volume = Math.abs(vol);
  }

  return {
    meshCount,
    visibleMeshCount,
    vertexCount,
    triangleCount,
    edgeCount,
    surfaceArea,
    volume,
    nodeCount,
    maxDepth,
    materialCount: materials.size,
    textureCount: textures.size,
    groupCount,
    skinnedMeshCount,
    indexedGeometryCount,
    bboxSize: { x: size.x, y: size.y, z: size.z },
    bboxDiagonal: diagonal,
    exactSkipped,
  };
}

/** 节点自身与所有祖先是否都可见 */
function isEffectivelyVisible(object: THREE.Object3D): boolean {
  let node: THREE.Object3D | null = object;
  while (node) {
    if (!node.visible) return false;
    node = node.parent;
  }
  return true;
}

/**
 * 只统计可见网格数（轻量，可高频重算）
 *
 * 节点显隐变化时不需要重算边数 / 表面积 / 体积这些昂贵指标，
 * 单独刷这一项即可。
 */
export function countVisibleMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh && isEffectivelyVisible(child)) {
      count++;
    }
  });
  return count;
}

/** 千分位格式化 */
export function formatCount(value: number): string {
  return value.toLocaleString('zh-CN');
}

/** 按量级选择小数位 */
export function formatMeasure(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1000) return value.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  if (abs >= 1) return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
  return value.toExponential(2);
}
