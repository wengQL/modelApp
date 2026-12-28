import * as THREE from 'three';
import { LightInfo, LightType } from '@/types';
import { useLightStore } from '@/stores';

export class LightManager {
  private scene: THREE.Scene;
  private lightMap: Map<string, THREE.Light> = new Map();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    // 同步 store 中的灯光到场景
    this.syncFromStore();
  }

  private syncFromStore(): void {
    const store = useLightStore.getState();
    for (const lightInfo of store.lights) {
      const threeLight = this.createThreeLight(lightInfo);
      if (threeLight) {
        this.scene.add(threeLight);
        this.lightMap.set(lightInfo.id, threeLight);
      }
    }
  }

  private createThreeLight(info: LightInfo): THREE.Light | null {
    let light: THREE.Light | null = null;
    const color = new THREE.Color(info.color);

    switch (info.type) {
      case 'ambient':
        light = new THREE.AmbientLight(color, info.intensity);
        break;
      case 'directional':
        light = new THREE.DirectionalLight(color, info.intensity);
        if (info.castShadow) {
          const dirLight = light as THREE.DirectionalLight;
          dirLight.castShadow = true;
          dirLight.shadow.mapSize.width = 2048;
          dirLight.shadow.mapSize.height = 2048;
          dirLight.shadow.camera.near = 0.5;
          dirLight.shadow.camera.far = 500;
          dirLight.shadow.bias = -0.001;
        }
        break;
      case 'point':
        light = new THREE.PointLight(
          color,
          info.intensity,
          info.distance ?? 100,
          info.decay ?? 2
        );
        if (info.castShadow) {
          light.castShadow = true;
          if (light.shadow) {
            light.shadow.mapSize.width = 1024;
            light.shadow.mapSize.height = 1024;
          }
        }
        break;
    }

    if (light) {
      light.name = info.name;
      light.visible = info.visible;
      light.position.set(
        info.position[0],
        info.position[1],
        info.position[2]
      );
    }

    return light;
  }

  addLight(info: LightInfo): THREE.Light | null {
    const threeLight = this.createThreeLight(info);
    if (threeLight) {
      this.scene.add(threeLight);
      this.lightMap.set(info.id, threeLight);
      useLightStore.getState().addLight(info);
    }
    return threeLight;
  }

  updateLight(id: string, updates: Partial<LightInfo>): void {
    const threeLight = this.lightMap.get(id);
    if (!threeLight) return;

    if (updates.color !== undefined) {
      const c = new THREE.Color(updates.color);
      if ('color' in threeLight) {
        (threeLight as THREE.AmbientLight).color = c;
      }
    }
    if (updates.intensity !== undefined) {
      threeLight.intensity = updates.intensity;
    }
    if (updates.visible !== undefined) {
      threeLight.visible = updates.visible;
    }
    if (updates.position !== undefined) {
      threeLight.position.set(
        updates.position[0],
        updates.position[1],
        updates.position[2]
      );
    }
    if (updates.castShadow !== undefined && threeLight instanceof THREE.DirectionalLight) {
      threeLight.castShadow = updates.castShadow;
    }
    useLightStore.getState().updateLight(id, updates);
  }

  removeLight(id: string): void {
    const threeLight = this.lightMap.get(id);
    if (threeLight) {
      this.scene.remove(threeLight);
      if ('dispose' in threeLight) {
        (threeLight as { dispose?: () => void }).dispose?.();
      }
      this.lightMap.delete(id);
    }
    useLightStore.getState().removeLight(id);
  }

  getLight(id: string): THREE.Light | undefined {
    return this.lightMap.get(id);
  }
}
