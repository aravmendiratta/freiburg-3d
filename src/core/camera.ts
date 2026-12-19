import * as THREE from 'three';
import CameraControls from 'camera-controls';
import type { DragMode, TerrainSampler } from '../types/city';

CameraControls.install({ THREE });

export interface FlightOptions {
  /** Flight duration in milliseconds (default 1800 ms). */
  durationMs?: number;
  /** Keep auto-rotate enabled after arrival (used by guided tour dwell). */
  autoRotateAfter?: boolean;
}

export interface CityCameraController {
  readonly controls: CameraControls;
  /** Smoothly animate camera eye & target to a viewpoint. */
  flyTo(eye: [number, number, number], target: [number, number, number], durationMs?: number): Promise<void>;
  /** Snap camera immediately without transition. */
  jumpTo(eye: [number, number, number], target: [number, number, number]): void;
  /** Toggle slow orbital azimuth rotation (e.g., during tour dwell). */
  setAutoRotate(enabled: boolean, speedRadPerSec?: number): void;
  /** Switch left-drag behavior between map panning and 3D orbiting. */
  setDragMode(mode: DragMode): void;
  getDragMode(): DragMode;
  /** Allow external controllers (like tour guide) to pause/resume arrow key movement. */
  setArrowNavigationBlocked(blocked: boolean): void;
  /** Register callback fired whenever the user manually interacts with the camera. */
  onUserInteract(cb: () => void): () => void;
  /** Advance controls, keyboard movement, flight interpolation, and terrain clamping. */
  update(dt: number): boolean;
  /** Read current camera eye and target coordinates. */
  getViewState(): { eye: [number, number, number]; target: [number, number, number] };
  dispose(): void;
}

interface ActiveFlight {
  startTimeMs: number;
  durationMs: number;
  startEye: THREE.Vector3;
  startTarget: THREE.Vector3;
  endEye: THREE.Vector3;
  endTarget: THREE.Vector3;
  arcLift: number;
  resolve: () => void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function createCameraController(
  camera: THREE.PerspectiveCamera,
  domElement: HTMLElement,
  heightAt: TerrainSampler
): CityCameraController {
  const controls = new CameraControls(camera, domElement);
  controls.smoothTime = 0.16;
  controls.draggingSmoothTime = 0.11;
  controls.restThreshold = 0.02;
  controls.minDistance = 14;
  controls.maxDistance = 14000;
  controls.minPolarAngle = 0.06;
  controls.maxPolarAngle = Math.PI * 0.455;
  controls.dollyToCursor = true;
  controls.dollySpeed = 1.05;
  controls.truckSpeed = 2.2;
  controls.azimuthRotateSpeed = 0.9;
  controls.polarRotateSpeed = 0.9;

  // Wide basin bounds so users can zoom way out and roam to suburbs & Black Forest
  const bounds = new THREE.Box3(
    new THREE.Vector3(-12000, -100, -12000),
    new THREE.Vector3(12000, 7500, 12000)
  );
  controls.setBoundary(bounds);
  controls.boundaryEnclosesCamera = false;

  let dragMode: DragMode = 'pan';
  let shiftHeld = false;
  const applyPointerBindings = (): void => {
    const leftPans = shiftHeld ? dragMode !== 'pan' : dragMode === 'pan';
    controls.mouseButtons.left = leftPans
      ? CameraControls.ACTION.TRUCK
      : CameraControls.ACTION.ROTATE;
    controls.mouseButtons.right = leftPans
      ? CameraControls.ACTION.ROTATE
      : CameraControls.ACTION.TRUCK;
    controls.mouseButtons.middle = CameraControls.ACTION.DOLLY;
    controls.touches.one = leftPans
      ? CameraControls.ACTION.TOUCH_TRUCK
      : CameraControls.ACTION.TOUCH_ROTATE;
    controls.touches.two = CameraControls.ACTION.TOUCH_DOLLY_ROTATE;
  };
  applyPointerBindings();

  const pressedKeys = new Set<string>();
  const interactListeners = new Set<() => void>();
  let activeFlight: ActiveFlight | null = null;
  let autoRotate = false;
  let autoRotateSpeed = 0.045;
  let arrowsBlocked = false;

  const tmpEye = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpEndEye = new THREE.Vector3();
  const tmpEndTarget = new THREE.Vector3();
  const tmpFlightEye = new THREE.Vector3();
  const tmpFlightTarget = new THREE.Vector3();

  const cancelFlight = (): void => {
    if (!activeFlight) return;
    const finish = activeFlight.resolve;
    activeFlight = null;
    finish();
  };

  const notifyUserInteract = (): void => {
    cancelFlight();
    autoRotate = false;
    for (const cb of interactListeners) {
      cb();
    }
  };

  const onControlStart = (): void => {
    notifyUserInteract();
  };

  const onWheel = (): void => {
    notifyUserInteract();
  };

  const onPointerDown = (): void => {
    notifyUserInteract();
  };

  const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Shift' && !shiftHeld) {
      shiftHeld = true;
      applyPointerBindings();
    }
    if (isTypingTarget(e.target)) return;
    const code = e.code;
    const isMoveKey =
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'KeyQ' ||
      code === 'KeyE' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      (!arrowsBlocked && (code === 'ArrowLeft' || code === 'ArrowRight'));

    if (!isMoveKey) return;
    pressedKeys.add(code);
    notifyUserInteract();
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'Shift' && shiftHeld) {
      shiftHeld = false;
      applyPointerBindings();
    }
    pressedKeys.delete(e.code);
  };

  const onBlur = (): void => {
    pressedKeys.clear();
    if (shiftHeld) {
      shiftHeld = false;
      applyPointerBindings();
    }
  };

  controls.addEventListener('controlstart', onControlStart);
  domElement.addEventListener('pointerdown', onPointerDown, { passive: true });
  domElement.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  const maxGroundAround = (x: number, z: number, r = 10): number => {
    return Math.max(
      heightAt(x, z),
      heightAt(x + r, z),
      heightAt(x - r, z),
      heightAt(x, z + r),
      heightAt(x, z - r)
    );
  };

  const clampAboveTerrain = (): void => {
    controls.getTarget(tmpTarget, false);
    controls.getPosition(tmpEye, false);

    const minTargetY = heightAt(tmpTarget.x, tmpTarget.z) + 1.5;
    const midGroundY = heightAt((tmpEye.x + tmpTarget.x) * 0.5, (tmpEye.z + tmpTarget.z) * 0.5) + 6;
    const minEyeY = Math.max(maxGroundAround(tmpEye.x, tmpEye.z, 10) + 10, midGroundY);

    let adjusted = false;
    if (tmpTarget.y < minTargetY) {
      const lift = minTargetY - tmpTarget.y;
      tmpTarget.y = minTargetY;
      tmpEye.y += lift;
      adjusted = true;
    }
    if (tmpEye.y < minEyeY) {
      tmpEye.y = minEyeY;
      adjusted = true;
    }

    if (adjusted) {
      controls.setLookAt(
        tmpEye.x,
        tmpEye.y,
        tmpEye.z,
        tmpTarget.x,
        tmpTarget.y,
        tmpTarget.z,
        false
      );
    }

    // Clamp transition destinations as well so damping doesn't keep pulling underground
    controls.getTarget(tmpEndTarget, true);
    controls.getPosition(tmpEndEye, true);
    const minEndTargetY = heightAt(tmpEndTarget.x, tmpEndTarget.z) + 1.5;
    const minEndEyeY = maxGroundAround(tmpEndEye.x, tmpEndEye.z, 10) + 10;
    if (tmpEndTarget.y < minEndTargetY || tmpEndEye.y < minEndEyeY) {
      const nextTargetY = Math.max(tmpEndTarget.y, minEndTargetY);
      const liftEnd = Math.max(0, minEndTargetY - tmpEndTarget.y);
      controls.setLookAt(
        tmpEndEye.x,
        Math.max(tmpEndEye.y + liftEnd, minEndEyeY),
        tmpEndEye.z,
        tmpEndTarget.x,
        nextTargetY,
        tmpEndTarget.z,
        false
      );
    }

    if (camera.position.y < minEyeY) {
      camera.position.y = minEyeY;
    }
  };

  const applyKeyboardDrone = (dt: number): boolean => {
    if (pressedKeys.size === 0) return false;

    controls.getTarget(tmpTarget, false);
    controls.getPosition(tmpEye, false);
    const dist = Math.max(30, tmpEye.distanceTo(tmpTarget));
    const speed = Math.min(950, Math.max(55, dist * 0.65)) * dt;

    let moved = false;
    let forward = 0;
    let strafe = 0;
    let vertical = 0;

    if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) forward += 1;
    if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) forward -= 1;
    if (pressedKeys.has('KeyD') || (!arrowsBlocked && pressedKeys.has('ArrowRight'))) strafe += 1;
    if (pressedKeys.has('KeyA') || (!arrowsBlocked && pressedKeys.has('ArrowLeft'))) strafe -= 1;
    if (pressedKeys.has('KeyE')) vertical += 1;
    if (pressedKeys.has('KeyQ')) vertical -= 1;

    if (forward !== 0) {
      void controls.forward(forward * speed, true);
      moved = true;
    }
    if (strafe !== 0) {
      void controls.truck(strafe * speed, 0, true);
      moved = true;
    }
    if (vertical !== 0) {
      void controls.elevate(vertical * speed * 0.75, true);
      moved = true;
    }

    return moved;
  };

  return {
    controls,

    flyTo(eye, target, durationMs = 2000) {
      cancelFlight();
      autoRotate = false;

      const clampedTargetY = Math.max(target[1], heightAt(target[0], target[2]));
      const clampedEyeY = Math.max(eye[1], heightAt(eye[0], eye[2]) + 8);
      const endEye = new THREE.Vector3(eye[0], clampedEyeY, eye[2]);
      const endTarget = new THREE.Vector3(target[0], clampedTargetY, target[2]);

      if (durationMs <= 16) {
        void controls.setLookAt(
          endEye.x,
          endEye.y,
          endEye.z,
          endTarget.x,
          endTarget.y,
          endTarget.z,
          false
        );
        return Promise.resolve();
      }

      controls.getPosition(tmpEye, false);
      controls.getTarget(tmpTarget, false);

      const startEye = tmpEye.clone();
      const startTarget = tmpTarget.clone();
      const travelDist = startEye.distanceTo(endEye);
      const arcLift = Math.min(260, travelDist * 0.08);

      return new Promise<void>((resolve) => {
        activeFlight = {
          startTimeMs: performance.now(),
          durationMs,
          startEye,
          startTarget,
          endEye,
          endTarget,
          arcLift,
          resolve,
        };
      });
    },

    jumpTo(eye, target) {
      cancelFlight();
      const clampedTargetY = Math.max(target[1], heightAt(target[0], target[2]));
      const clampedEyeY = Math.max(eye[1], heightAt(eye[0], eye[2]) + 8);
      void controls.setLookAt(
        eye[0],
        clampedEyeY,
        eye[2],
        target[0],
        clampedTargetY,
        target[2],
        false
      );
      controls.update(0);
    },

    setAutoRotate(enabled, speedRadPerSec = 0.045) {
      autoRotate = enabled;
      autoRotateSpeed = speedRadPerSec;
    },

    setDragMode(mode) {
      dragMode = mode;
      applyPointerBindings();
    },

    getDragMode() {
      return dragMode;
    },

    setArrowNavigationBlocked(blocked) {
      arrowsBlocked = blocked;
      if (blocked) {
        pressedKeys.delete('ArrowLeft');
        pressedKeys.delete('ArrowRight');
      }
    },

    onUserInteract(cb) {
      interactListeners.add(cb);
      return () => {
        interactListeners.delete(cb);
      };
    },

    update(dt) {
      const clampedDt = Math.min(0.1, Math.max(0, dt));
      let changed = false;

      if (activeFlight) {
        const elapsed = performance.now() - activeFlight.startTimeMs;
        const rawT = Math.min(1, elapsed / activeFlight.durationMs);
        const eased = easeInOutCubic(rawT);

        tmpFlightEye.lerpVectors(activeFlight.startEye, activeFlight.endEye, eased);
        tmpFlightEye.y += Math.sin(rawT * Math.PI) * activeFlight.arcLift;
        tmpFlightTarget.lerpVectors(activeFlight.startTarget, activeFlight.endTarget, eased);

        tmpFlightTarget.y = Math.max(
          tmpFlightTarget.y,
          heightAt(tmpFlightTarget.x, tmpFlightTarget.z)
        );
        tmpFlightEye.y = Math.max(
          tmpFlightEye.y,
          heightAt(tmpFlightEye.x, tmpFlightEye.z) + 8
        );

        void controls.setLookAt(
          tmpFlightEye.x,
          tmpFlightEye.y,
          tmpFlightEye.z,
          tmpFlightTarget.x,
          tmpFlightTarget.y,
          tmpFlightTarget.z,
          false
        );

        if (rawT >= 1) {
          const resolve = activeFlight.resolve;
          activeFlight = null;
          resolve();
        }
        changed = true;
      } else {
        if (applyKeyboardDrone(clampedDt)) {
          changed = true;
        }
        if (autoRotate && pressedKeys.size === 0) {
          void controls.rotate(autoRotateSpeed * clampedDt, 0, false);
          changed = true;
        }
      }

      if (controls.update(clampedDt)) {
        changed = true;
      }

      clampAboveTerrain();
      return changed;
    },

    getViewState() {
      controls.getPosition(tmpEye, false);
      controls.getTarget(tmpTarget, false);
      return {
        eye: [
          Math.round(tmpEye.x * 10) / 10,
          Math.round(tmpEye.y * 10) / 10,
          Math.round(tmpEye.z * 10) / 10,
        ],
        target: [
          Math.round(tmpTarget.x * 10) / 10,
          Math.round(tmpTarget.y * 10) / 10,
          Math.round(tmpTarget.z * 10) / 10,
        ],
      };
    },

    dispose() {
      cancelFlight();
      controls.removeEventListener('controlstart', onControlStart);
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      controls.dispose();
    },
  };
}
