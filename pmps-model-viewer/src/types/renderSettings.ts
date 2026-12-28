import * as THREE from 'three';

/**
 * 渲染增强（屏幕空间后处理）配置
 *
 * 全部为屏幕空间近似技术，不依赖硬件光追 API（WebGL2 无此能力）。
 */
export interface RenderSettings {
  /** 是否启用后处理链（关闭后回退到原始光栅化） */
  postProcessing: boolean;

  /** 环境光遮蔽 GTAO */
  ao: {
    enabled: boolean;
    /** 采样半径（世界单位，随模型尺寸自适应缩放） */
    radius: number;
    /** 强度 */
    intensity: number;
    /** 距离衰减指数 */
    distanceExponent: number;
    /** 采样数，越高越干净越慢 */
    samples: number;
  };

  /** 屏幕空间反射 SSR */
  ssr: {
    enabled: boolean;
    /** 反射强度 */
    opacity: number;
    /** 最大追踪距离 */
    maxDistance: number;
    /** 厚度阈值 */
    thickness: number;
  };

  /** 泛光 */
  bloom: {
    enabled: boolean;
    /** 强度 */
    strength: number;
    /** 半径 */
    radius: number;
    /** 亮度阈值 */
    threshold: number;
  };

  /** 抗锯齿 SMAA（后处理链开启时 MSAA 不可用，需要 SMAA 兜底） */
  antialias: boolean;

  /** 基于图像的环境光照 IBL */
  ibl: {
    enabled: boolean;
    /** 环境光强度 */
    intensity: number;
    /** 是否把环境作为可见背景 */
    showBackground: boolean;
  };

  /** 阴影 */
  shadow: {
    /** 是否启用阴影 */
    enabled: boolean;
    /** 阴影贴图分辨率 */
    mapSize: number;
    /** 阴影类型 */
    type: 'pcf' | 'pcfSoft' | 'vsm';
  };
}

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  postProcessing: true,
  ao: {
    enabled: true,
    radius: 1.0,
    intensity: 1.0,
    distanceExponent: 1.0,
    samples: 16,
  },
  ssr: {
    // 默认关闭：SSR 对自遮挡严重的 CAD 模型容易出现缺失，先保守
    enabled: false,
    opacity: 0.5,
    maxDistance: 10,
    thickness: 0.05,
  },
  bloom: {
    enabled: true,
    strength: 0.25,
    radius: 0.5,
    threshold: 0.9,
  },
  antialias: true,
  ibl: {
    enabled: true,
    intensity: 0.6,
    showBackground: false,
  },
  shadow: {
    enabled: true,
    mapSize: 2048,
    type: 'pcfSoft',
  },
};

const STORAGE_KEY = 'pmps.render-settings.v1';

/**
 * 读取持久化的渲染设置，与默认值做深合并。
 * 读取失败（隐私模式、JSON 损坏）时静默回退默认值。
 */
export function loadRenderSettings(): RenderSettings {
  const base = structuredClone(DEFAULT_RENDER_SETTINGS);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<RenderSettings>;
    return mergeSettings(base, saved);
  } catch {
    return base;
  }
}

/** 写入渲染设置，失败时静默忽略（不阻断交互） */
export function saveRenderSettings(settings: RenderSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage 不可用时放弃持久化
  }
}

function mergeSettings(
  base: RenderSettings,
  saved: Partial<RenderSettings>
): RenderSettings {
  const out = { ...base };
  if (typeof saved.postProcessing === 'boolean') {
    out.postProcessing = saved.postProcessing;
  }
  if (typeof saved.antialias === 'boolean') {
    out.antialias = saved.antialias;
  }
  for (const group of ['ao', 'ssr', 'bloom', 'ibl'] as const) {
    const savedGroup = saved[group];
    if (savedGroup && typeof savedGroup === 'object') {
      out[group] = { ...base[group], ...savedGroup } as never;
    }
  }
  if (saved.shadow && typeof saved.shadow === 'object') {
    out.shadow = { ...base.shadow, ...saved.shadow };
  }
  return out;
}

/** 把设置里的阴影类型映射到 three 常量 */
export function toShadowMapType(
  type: RenderSettings['shadow']['type']
): THREE.ShadowMapType {
  switch (type) {
    case 'pcf':
      return THREE.PCFShadowMap;
    case 'vsm':
      return THREE.VSMShadowMap;
    case 'pcfSoft':
    default:
      return THREE.PCFSoftShadowMap;
  }
}
