import { create } from 'zustand';
import { MaterialInfo } from '@/types';

interface MaterialStoreState {
  materials: MaterialInfo[];
  selectedMaterialId: string | null;
  addMaterial: (material: MaterialInfo) => void;
  updateMaterial: (id: string, updates: Partial<MaterialInfo>) => void;
  removeMaterial: (id: string) => void;
  selectMaterial: (id: string | null) => void;
}

export const useMaterialStore = create<MaterialStoreState>((set) => ({
  materials: [],
  selectedMaterialId: null,
  addMaterial: (material) =>
    set((state) => ({ materials: [...state.materials, material] })),
  updateMaterial: (id, updates) =>
    set((state) => ({
      materials: state.materials.map((m) =>
        m.id === id ? { ...m, ...updates } : m
      ),
    })),
  removeMaterial: (id) =>
    set((state) => ({
      materials: state.materials.filter((m) => m.id !== id),
      selectedMaterialId:
        state.selectedMaterialId === id ? null : state.selectedMaterialId,
    })),
  selectMaterial: (id) => set({ selectedMaterialId: id }),
}));
