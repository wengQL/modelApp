import { useRef, useEffect, useCallback } from 'react';
import { SceneManager } from '@/engine';
import { useModelStore } from '@/stores';
import './Viewport.css';

interface ViewportProps {
  sceneManager: SceneManager | null;
  onSceneManagerReady: (sm: SceneManager) => void;
}

/** 判定为「单击」的最大位移（像素），超出视为拖拽旋转/平移 */
const CLICK_MOVE_TOLERANCE = 5;
/** 判定为「单击」的最大按压时长（毫秒） */
const CLICK_TIME_TOLERANCE = 400;

interface PointerDownInfo {
  button: number;
  x: number;
  y: number;
  time: number;
}

export function Viewport({ sceneManager, onSceneManagerReady }: ViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const smRef = useRef<SceneManager | null>(null);
  const pointerDownRef = useRef<PointerDownInfo | null>(null);

  const initScene = useCallback(() => {
    if (!canvasRef.current || smRef.current) return;

    const sm = new SceneManager(canvasRef.current);
    smRef.current = sm;
    sm.start();
    onSceneManagerReady(sm);
  }, [onSceneManagerReady]);

  useEffect(() => {
    initScene();

    return () => {
      if (smRef.current) {
        smRef.current.dispose();
        smRef.current = null;
      }
    };
  }, [initScene]);

  // 右键单击选中 / 中键单击放大指向区域
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handlePointerDown = (event: PointerEvent) => {
      pointerDownRef.current = {
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        time: performance.now(),
      };
    };

    const handlePointerUp = (event: PointerEvent) => {
      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (!down || down.button !== event.button) return;

      // 位移或时长超限视为拖拽，不触发点选
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      if (moved > CLICK_MOVE_TOLERANCE) return;
      if (performance.now() - down.time > CLICK_TIME_TOLERANCE) return;

      const sm = smRef.current;
      if (!sm) return;

      if (event.button === 2) {
        // 右键：选中模型 / 节点（联动场景树）
        sm.selectAtClientPoint(event.clientX, event.clientY);
      } else if (event.button === 1) {
        // 中键：朝指向的模型区域放大
        event.preventDefault();
        sm.zoomAtClientPoint(event.clientX, event.clientY);
      } else if (event.button === 0) {
        // 左键单击空白处取消选中；点在模型上保持当前选中
        if (!sm.pickAtClientPoint(event.clientX, event.clientY)) {
          useModelStore.getState().clearSelection();
        }
      }
    };

    // 中键默认会触发浏览器自动滚动，需要拦掉
    const handleMouseDown = (event: MouseEvent) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    };

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('mousedown', handleMouseDown);
    canvas.addEventListener('contextmenu', handleContextMenu);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('mousedown', handleMouseDown);
      canvas.removeEventListener('contextmenu', handleContextMenu);
    };
  }, []);

  return (
    <div className="viewport-container">
      <canvas ref={canvasRef} className="viewport-canvas" />
      {!sceneManager && (
        <div className="viewport-placeholder">
          <div className="placeholder-content">
            <div className="placeholder-icon">📐</div>
            <h2>永磁推进系统三维模型浏览器</h2>
            <p>从左侧模型库选择模型打开</p>
            <div className="supported-formats">
              <span>GLB</span>
              <span>GLTF</span>
              <span>FBX</span>
              <span>OBJ</span>
              <span>STL</span>
              <span>STEP</span>
              <span>STP</span>
              <span>VIS</span>
              <span>VSN</span>
            </div>
          </div>
        </div>
      )}
      <div className="viewport-hint">
        右键单击模型：选中并高亮 · 中键单击模型：放大该区域 · 左键拖拽：旋转
      </div>
    </div>
  );
}
