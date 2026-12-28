import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class CameraManager {
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private defaultPosition: THREE.Vector3;
  private defaultTarget: THREE.Vector3;

  constructor(camera: THREE.PerspectiveCamera, controls: OrbitControls) {
    this.camera = camera;
    this.controls = controls;
    this.defaultPosition = camera.position.clone();
    this.defaultTarget = controls.target.clone();
  }

  getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  getControls(): OrbitControls {
    return this.controls;
  }

  focusOn(center: THREE.Vector3, size: number, immediate = false): void {
    const safeSize = Math.max(size, 1);
    const fov = this.camera.fov * (Math.PI / 180);
    const horizontalFov = 2 * Math.atan(Math.tan(fov / 2) * this.camera.aspect);
    const verticalDistance = safeSize / (2 * Math.tan(fov / 2));
    const horizontalDistance = safeSize / (2 * Math.tan(horizontalFov / 2));
    const distance = Math.max(verticalDistance, horizontalDistance) * 1.5;

    this.configureRange(safeSize, distance);

    const targetPos = new THREE.Vector3(
      center.x + distance * 0.5,
      center.y + distance * 0.3,
      center.z + distance
    );

    if (immediate) {
      this.camera.position.copy(targetPos);
      this.controls.target.copy(center);
      this.controls.update();
      return;
    }

    this.animateCamera(targetPos, center);
  }

  reset(): void {
    this.animateCamera(this.defaultPosition, this.defaultTarget);
  }

  /**
   * 朝指定世界坐标点放大视角（保持当前视线方向不变）
   *
   * 用于「中键点击模型某处 → 放大该区域」：把旋转中心移到指向点，
   * 并按 factor 缩短观察距离。只放大不缩小，避免点到远处大部件时反而拉远。
   *
   * @param point 鼠标指向的世界坐标
   * @param factor 距离缩放系数，0.45 表示拉近到原来的 45%
   */
  zoomToPoint(point: THREE.Vector3, factor = 0.45): void {
    const toCamera = this.camera.position.clone().sub(point);
    const currentDistance = toCamera.length();
    if (!Number.isFinite(currentDistance) || currentDistance <= 0) {
      return;
    }
    const direction = toCamera.divideScalar(currentDistance);

    // 以「相机到指向点的距离」为基准，保证每次点击都是放大
    const baseDistance = Math.max(currentDistance, 1e-6);
    const targetDistance = Math.max(
      baseDistance * factor,
      this.controls.minDistance
    );

    const targetPos = point.clone().addScaledVector(direction, targetDistance);

    // 拉近后原先的近裁剪面可能把目标切掉，按新距离同步收紧
    const safeNear = Math.max(Math.min(this.camera.near, targetDistance / 100), 1e-4);
    if (safeNear < this.camera.near) {
      this.camera.near = safeNear;
      this.camera.updateProjectionMatrix();
    }

    this.animateCamera(targetPos, point.clone());
  }

  private animateCamera(
    targetPos: THREE.Vector3,
    targetLookAt: THREE.Vector3
  ): void {
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    const startTime = performance.now();
    const duration = 1000;

    const animate = (time: number): void => {
      const elapsed = time - startTime;
      const t = Math.min(elapsed / duration, 1.0);
      const ease = 1 - Math.pow(1 - t, 3);

      this.camera.position.lerpVectors(startPos, targetPos, ease);
      this.controls.target.lerpVectors(startTarget, targetLookAt, ease);
      this.controls.update();

      if (t < 1) {
        requestAnimationFrame(animate);
      }
    };

    requestAnimationFrame(animate);
  }

  setDefaultPosition(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.defaultPosition.copy(pos);
    this.defaultTarget.copy(target);
  }

  private configureRange(size: number, distance: number): void {
    const radius = Math.max(size * Math.sqrt(3) * 0.5, 1);
    const maxDistance = Math.max(distance * 6, radius * 8, 500);

    this.camera.near = Math.max(Math.min(size / 1000, distance / 1000), 0.01);
    this.camera.far = Math.max(maxDistance + radius * 4, 10000);
    this.camera.updateProjectionMatrix();

    this.controls.minDistance = Math.max(size / 100000, 0.001);
    this.controls.maxDistance = maxDistance;
  }
}
