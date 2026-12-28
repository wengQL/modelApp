import { useCallback } from 'react';
import {
  Slider,
  ColorPicker,
  Typography,
  Space,
  Divider,
  Empty,
  Switch,
} from 'antd';
import { useModelStore, useMaterialStore } from '@/stores';
import { SceneManager } from '@/engine';
import * as THREE from 'three';

const { Text } = Typography;

interface MaterialEditorProps {
  sceneManager: SceneManager | null;
}

export function MaterialEditor({ sceneManager }: MaterialEditorProps) {
  const selectedModelId = useModelStore((s) => s.selectedModelId);
  const models = useModelStore((s) => s.models);
  const materials = useMaterialStore((s) => s.materials);
  const selectedMaterialId = useMaterialStore((s) => s.selectedMaterialId);
  const selectMaterial = useMaterialStore((s) => s.selectMaterial);
  const updateMaterial = useMaterialStore((s) => s.updateMaterial);

  const getSelectedModelMaterials = useCallback(() => {
    if (!selectedModelId) return [];
    const model = models.find((m) => m.id === selectedModelId);
    if (!model) return [];

    const mats: Array<{ id: string; name: string; material: THREE.MeshStandardMaterial | THREE.Material }> = [];
    model.object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const mat = child.material;
        const matId = `mat_${child.name}_${child.id}`;
        if (Array.isArray(mat)) {
          mat.forEach((m, i) => {
            mats.push({ id: `${matId}_${i}`, name: `${child.name || 'Mesh'}_${i}`, material: m as THREE.MeshStandardMaterial });
          });
        } else {
          mats.push({ id: matId, name: child.name || 'Mesh', material: mat });
        }
      }
    });
    return mats;
  }, [selectedModelId, models]);

  const modelMats = getSelectedModelMaterials();

  const handleUpdateMaterial = useCallback(
    (child: THREE.Mesh, updates: Partial<THREE.MeshStandardMaterial>) => {
      const mat = child.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => {
          const stdMat = m as THREE.MeshStandardMaterial;
          Object.assign(stdMat, updates);
          stdMat.needsUpdate = true;
        });
      } else {
        const stdMat = mat as THREE.MeshStandardMaterial;
        Object.assign(stdMat, updates);
        stdMat.needsUpdate = true;
      }
    },
    []
  );

  const handleUpdateAllMaterials = useCallback(
    (updates: Partial<THREE.MeshStandardMaterial>) => {
      if (!selectedModelId) return;
      const model = models.find((m) => m.id === selectedModelId);
      if (!model) return;
      model.object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          handleUpdateMaterial(child, updates);
        }
      });
    },
    [selectedModelId, models, handleUpdateMaterial]
  );

  if (!selectedModelId) {
    return (
      <div className="editor-content">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="请先在场景树或视口中选择模型"
        />
      </div>
    );
  }

  const firstMat = modelMats[0];
  if (!firstMat) {
    return (
      <div className="editor-content">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="所选模型不包含材质"
        />
      </div>
    );
  }

  const stdMat = firstMat.material as THREE.MeshStandardMaterial;

  return (
    <div className="editor-content">
      <Space direction="vertical" style={{ width: '100%' }} size="small">
        <Text type="secondary" style={{ fontSize: 12 }}>
          材质属性
        </Text>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>颜色</Text>
          <ColorPicker
            value={`#${stdMat.color.getHexString()}`}
            onChange={(_, hex) =>
              handleUpdateAllMaterials({ color: new THREE.Color(hex) })
            }
            size="small"
            style={{ marginLeft: 8 }}
          />
        </div>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            金属度: {stdMat.metalness.toFixed(2)}
          </Text>
          <Slider
            min={0}
            max={1}
            step={0.01}
            value={stdMat.metalness}
            onChange={(v) => handleUpdateAllMaterials({ metalness: v })}
          />
        </div>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            粗糙度: {stdMat.roughness.toFixed(2)}
          </Text>
          <Slider
            min={0}
            max={1}
            step={0.01}
            value={stdMat.roughness}
            onChange={(v) => handleUpdateAllMaterials({ roughness: v })}
          />
        </div>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            透明度: {stdMat.opacity.toFixed(2)}
          </Text>
          <Slider
            min={0}
            max={1}
            step={0.01}
            value={stdMat.opacity}
            onChange={(v) => handleUpdateAllMaterials({ opacity: v, transparent: v < 1 })}
          />
        </div>

        <Divider style={{ margin: '4px 0' }} />

        <Text type="secondary" style={{ fontSize: 12 }}>自发光</Text>
        <div>
          <ColorPicker
            value={`#${stdMat.emissive.getHexString()}`}
            onChange={(_, hex) =>
              handleUpdateAllMaterials({ emissive: new THREE.Color(hex) })
            }
            size="small"
          />
        </div>

        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            自发光强度: {stdMat.emissiveIntensity.toFixed(1)}
          </Text>
          <Slider
            min={0}
            max={5}
            step={0.1}
            value={stdMat.emissiveIntensity}
            onChange={(v) => handleUpdateAllMaterials({ emissiveIntensity: v })}
          />
        </div>

        <Divider style={{ margin: '4px 0' }} />

        <Space>
          <Text type="secondary" style={{ fontSize: 11 }}>线框</Text>
          <Switch
            size="small"
            checked={stdMat.wireframe}
            onChange={(v) => handleUpdateAllMaterials({ wireframe: v })}
          />
        </Space>
      </Space>
    </div>
  );
}
