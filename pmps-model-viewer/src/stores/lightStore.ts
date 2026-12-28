import { create } from 'zustand';
import { LightInfo } from '@/types';

interface LightStoreState {
  lights: LightInfo[];
  selectedLightId: string | null;
  addLight: (light: LightInfo) => void;
  updateLight: (id: string, updates: Partial<LightInfo>) => void;
  removeLight: (id: string) => void;
  duplicateLight: (id: string) => void;
  toggleLight: (id: string) => void;
  selectLight: (id: string | null) => void;
}

let lightCounter = 0;
const generateId = () => `light_${Date.now()}_${++lightCounter}`;

export const useLightStore = create<LightStoreState>((set, get) => ({
  lights: [],
  selectedLightId: null,
  addLight: (light) =>
    set((state) => ({ lights: [...state.lights, light] })),
  updateLight: (id, updates) =>
    set((state) => ({
      lights: state.lights.map((l) =>
        l.id === id ? { ...l, ...updates } : l
      ),
    })),
  removeLight: (id) =>
    set((state) => ({
      lights: state.lights.filter((l) => l.id !== id),
      selectedLightId:
        state.selectedLightId === id ? null : state.selectedLightId,
    })),
  duplicateLight: (id) => {
    const light = get().lights.find((l) => l.id === id);
    if (light) {
      const newLight: LightInfo = {
        ...light,
        id: generateId(),
        name: `${light.name}_copy`,
        position: [
          light.position[0] + 2,
          light.position[1],
          light.position[2],
        ],
      };
      set((state) => ({ lights: [...state.lights, newLight] }));
    }
  },
  toggleLight: (id) =>
    set((state) => ({
      lights: state.lights.map((l) =>
        l.id === id ? { ...l, visible: !l.visible } : l
      ),
    })),
  selectLight: (id) => set({ selectedLightId: id }),
}));
