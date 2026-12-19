import './styles/main.css';
import * as THREE from 'three';
import { createAtmosphere, uniforms } from './atmosphere/atmosphere';
import { createBuildingManager } from './core/buildings';
import { createCameraController } from './core/camera';
import { loadBuildingChunk, loadCity, loadManifest, loadTerrain } from './core/loader';
import { buildTerrainScene, createTerrainSampler } from './core/terrain';
import { buildLandmarks } from './landmarks/landmarks';
import { plantTrees } from './simulation/details';
import { createTraffic } from './simulation/traffic';
import { createTourGuide } from './tour/guide';
import { buildTourStops } from './tour/places';
import { createShowcaseDirector } from './tour/showcase';
import type { ChunkDescriptor } from './types/city';
import { createHud } from './ui/hud';

function setStatus(text: string): void {
  const el = document.getElementById('status');
  if (el) el.textContent = text;
}

function sortChunksCenterFirst(
  chunks: ChunkDescriptor[],
  focusX: number,
  focusZ: number
): ChunkDescriptor[] {
  return [...chunks].sort((a, b) => {
    const da = (a.cx - focusX) ** 2 + (a.cz - focusZ) ** 2;
    const db = (b.cx - focusX) ** 2 + (b.cz - focusZ) ** 2;
    return da - db;
  });
}

async function boot(): Promise<void> {
  const lite =
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 640 ||
    (navigator.hardwareConcurrency || 8) <= 4;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, lite ? 1.05 : 1.35);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    4,
    28000
  );

  const shadowSize = lite ? 1024 : 2048;
  const atmosphere = createAtmosphere(scene, renderer, shadowSize);

  setStatus('Loading elevation & city map…');
  const [grid, city, manifest] = await Promise.all([
    loadTerrain(),
    loadCity(),
    loadManifest(),
  ]);

  setStatus('Painting Freiburg terrain & waterways…');
  const heightAt = createTerrainSampler(grid);
  buildTerrainScene(scene, renderer, grid, city, heightAt, lite);

  const landmarks = buildLandmarks(scene, heightAt);
  plantTrees(scene, city.trees, heightAt, lite);
  const traffic = createTraffic(scene, city, heightAt, lite);
  const buildings = createBuildingManager(scene, lite);

  const cameraCtrl = createCameraController(camera, renderer.domElement, heightAt);
  const stops = buildTourStops(heightAt);

  let guide: ReturnType<typeof createTourGuide> | null = null;
  let showcase: ReturnType<typeof createShowcaseDirector> | null = null;
  const hud = createHud(stops, uniforms, cameraCtrl, {
    onSelectStop(id) {
      guide?.goToStop(id, { durationMs: 2000, startPlaying: false });
    },
    onToggleTour() {
      guide?.toggleTour();
    },
    onModeChange(mode) {
      atmosphere.setMode(mode);
      atmosphere.invalidateShadow();
    },
    onDragModeChange(mode) {
      cameraCtrl.setDragMode(mode);
    },
    onLifeToggle(visible) {
      traffic.setVisible(visible);
    },
    onBaechleToggle() {
      // Shared uniform baechleGlow updated directly in HUD
    },
    onShowcase() {
      if (showcase?.isPlaying()) {
        showcase.stop();
      } else {
        showcase?.start({ record: true });
      }
    },
  });

  guide = createTourGuide({
    stops,
    camera: cameraCtrl,
    heightAt,
    dom: hud.guideDom,
    onStateChange({ activeStopId, playing }) {
      hud.setActiveStop(activeStopId);
      hud.setTourPlaying(playing);
    },
  });

  showcase = createShowcaseDirector({
    canvas: renderer.domElement,
    renderer,
    camera,
    cameraCtrl,
    heightAt,
    getBasePixelRatio: () => Math.min(window.devicePixelRatio || 1, lite ? 1.05 : 1.35),
    renderStep(stepDt, lookTarget) {
      const targetDist = camera.position.distanceTo(lookTarget);
      atmosphere.update(stepDt, camera, targetDist);
      const night = uniforms.night.value;
      landmarks.update(night);
      traffic.setNight(night);
      renderer.render(scene, camera);
    },
    setMode(mode, instant) {
      hud.setMode(mode, false);
      atmosphere.setMode(mode, instant);
      atmosphere.invalidateShadow();
    },
    setBaechle(active) {
      hud.setBaechle(active, false);
    },
    getMode: () => hud.getMode(),
    getBaechle: () => hud.getBaechle(),
    onStart() {
      guide?.closeCard();
      traffic.setVisible(true);
    },
  });

  // Apply initial URL hash state (Day/Night, Drag Mode, Bächle, Mensas, initial camera/stop)
  const initial = hud.getInitialState();
  atmosphere.setMode(initial.mode, true);
  cameraCtrl.setDragMode(initial.dragMode);
  hud.setBaechle(initial.baechleGlow);
  traffic.setNight(uniforms.night.value);

  let focusX = 0;
  let focusZ = 0;
  if (initial.eye && initial.target) {
    cameraCtrl.jumpTo(initial.eye, initial.target);
    focusX = initial.target[0];
    focusZ = initial.target[2];
  } else if (initial.stopId) {
    const startStop = stops.find((s) => s.id === initial.stopId) ?? stops[0];
    if (startStop) {
      cameraCtrl.jumpTo(startStop.eye, startStop.target);
      focusX = startStop.target[0];
      focusZ = startStop.target[2];
      // Show stop card immediately if user deep-linked to a specific landmark
      if (startStop.id !== 'overview') {
        guide.goToStop(startStop.id, { durationMs: 0, startPlaying: false });
      }
    }
  } else if (stops[0]) {
    cameraCtrl.jumpTo(stops[0].eye, stops[0].target);
  }

  // Stream building chunks center-first
  const sortedChunks = sortChunksCenterFirst(manifest.chunks, focusX, focusZ);
  if (sortedChunks.length > 0) {
    setStatus('Loading Old Town buildings…');
    const first = sortedChunks[0];
    const chunk0 = await loadBuildingChunk(first.file, first.id);
    buildings.addBuildingChunk(chunk0);
    atmosphere.invalidateShadow();
  }

  // First render ready — fade out loading curtain immediately
  const targetVec = new THREE.Vector3();
  cameraCtrl.controls.getTarget(targetVec, false);
  atmosphere.update(0, camera, camera.position.distanceTo(targetVec));
  landmarks.update(uniforms.night.value);
  traffic.setNight(uniforms.night.value);
  hud.updateLabels(camera);
  renderer.render(scene, camera);
  hud.hideLoading();

  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get('showcase') === '1') {
    showcase.start({ record: false, loop: true });
  }

  // Stream remaining chunks silently in background with concurrency 2
  const remaining = sortedChunks.slice(1);
  if (remaining.length > 0) {
    const streamRemaining = async (): Promise<void> => {
      let nextIdx = 0;
      const workerCount = Math.min(2, remaining.length);

      const pump = async (): Promise<void> => {
        while (nextIdx < remaining.length) {
          const desc = remaining[nextIdx++];
          try {
            const decoded = await loadBuildingChunk(desc.file, desc.id);
            buildings.addBuildingChunk(decoded);
            atmosphere.invalidateShadow();
          } catch (err) {
            console.warn(`Failed to load building chunk "${desc.file}":`, err);
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => pump()));
      atmosphere.invalidateShadow();
    };
    void streamRemaining();
  }

  // Click-to-inspect raycaster (pointerdown -> pointerup < 5px)
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let activePointerId = -1;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    activePointerId = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || e.pointerId !== activePointerId) return;
    activePointerId = -1;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 5) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hit = buildings.pickBuilding(raycaster, city.notableBuildings);
    if (hit) {
      guide?.showBuilding(hit);
    }
  });

  // Resize handler
  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1.05 : 1.35));
    renderer.setSize(w, h);
  });

  // Main animation loop
  let lastMs = performance.now();

  const tick = (nowMs: number): void => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    const inShowcase = showcase?.update(dt) ?? false;
    if (inShowcase) {
      // During offline MP4 export, renderStep() drives rendering at fixed 1/60s
      // so skip duplicate rAF renders; for live ?showcase=1 preview, render camera pose directly.
      if (!document.getElementById('showcase-pill')?.classList.contains('is-recording')) {
        cameraCtrl.controls.getTarget(targetVec, false);
        atmosphere.update(dt, camera, camera.position.distanceTo(targetVec));
        const night = uniforms.night.value;
        landmarks.update(night);
        traffic.setNight(night);
        renderer.render(scene, camera);
      }
      return;
    }

    cameraCtrl.update(dt);
    guide?.update(dt);

    cameraCtrl.controls.getTarget(targetVec, false);
    const targetDist = camera.position.distanceTo(targetVec);

    atmosphere.update(dt, camera, targetDist);

    const night = uniforms.night.value;
    landmarks.update(night);
    traffic.setNight(night);

    hud.updateLabels(camera);
    renderer.render(scene, camera);
  };

  requestAnimationFrame(tick);
}

boot().catch((err) => {
  console.error('Freiburg 3D boot failed:', err);
  setStatus('Unable to load Freiburg 3D city data. Please refresh or check connection.');
});
