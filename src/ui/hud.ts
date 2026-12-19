import * as THREE from 'three';
import type { CityCameraController } from '../core/camera';
import type { TourGuideElements } from '../tour/guide';
import type { DragMode, PlaceCategory, SharedUniforms, TimeMode, TourStop } from '../types/city';

export interface InitialHashState {
  mode: TimeMode;
  dragMode: DragMode;
  baechleGlow: boolean;
  eye: [number, number, number] | null;
  target: [number, number, number] | null;
  stopId: string | null;
}

export interface HudCallbacks {
  onSelectStop(id: string): void;
  onToggleTour(): void;
  onModeChange(mode: TimeMode): void;
  onDragModeChange(mode: DragMode): void;
  onLifeToggle(visible: boolean): void;
  onBaechleToggle(active: boolean): void;
  onShowcase?(): void;
}

export interface HudController {
  readonly guideDom: TourGuideElements;
  getInitialState(): InitialHashState;
  setActiveStop(stopId: string | null): void;
  setTourPlaying(playing: boolean): void;
  setMode(mode: TimeMode, syncHash?: boolean): void;
  getMode(): TimeMode;
  setDragMode(mode: DragMode, syncHash?: boolean): void;
  setBaechle(active: boolean, syncHash?: boolean): void;
  getBaechle(): boolean;
  setStatus(message: string): void;
  hideLoading(): void;
  updateLabels(camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

interface PinEntry {
  stop: TourStop;
  worldPos: THREE.Vector3;
  button: HTMLButtonElement;
  priority: number;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required HUD element "#${id}".`);
  }
  return node as T;
}

function parseTuple3(raw: string | null): [number, number, number] | null {
  if (!raw) return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  return [parts[0], parts[1], parts[2]];
}

function isTimeMode(value: string | null): value is TimeMode {
  return value === 'day' || value === 'night';
}

function isDragMode(value: string | null): value is DragMode {
  return value === 'pan' || value === 'orbit';
}

function isPlaceCategory(value: string | null): value is PlaceCategory {
  return value === 'all' || value === 'landmarks' || value === 'campus' || value === 'mensa';
}

export function createHud(
  stops: TourStop[],
  sharedUniforms: SharedUniforms,
  cameraCtrl: CityCameraController,
  callbacks: HudCallbacks,
): HudController {
  const labelsLayer = el<HTMLElement>('labels');
  const hudPanel = el<HTMLElement>('hud-panel');
  const dockToggle = el<HTMLButtonElement>('dock-toggle');
  const placeCatsGroup = el<HTMLElement>('place-cats');
  const placesNav = el<HTMLElement>('places');
  const tourBtn = el<HTMLButtonElement>('tour');
  const lifeToggle = el<HTMLInputElement>('life-toggle');
  const baechleToggle = el<HTMLInputElement>('baechle-toggle');
  const dayNightGroup = el<HTMLElement>('day-night');
  const dragModeGroup = el<HTMLElement>('drag-mode');
  const showcaseBtn = el<HTMLButtonElement>('showcase-btn');
  const shareBtn = el<HTMLButtonElement>('share-btn');
  const helpBtn = el<HTMLButtonElement>('help-btn');
  const guideTip = el<HTMLElement>('guide-tip');
  const guideDismiss = el<HTMLButtonElement>('guide-dismiss');
  const guideOk = el<HTMLButtonElement>('guide-ok');
  const guideStartTour = el<HTMLButtonElement>('guide-start-tour');
  const placesPrev = el<HTMLButtonElement>('places-prev');
  const placesNext = el<HTMLButtonElement>('places-next');
  const loadingOverlay = el<HTMLElement>('loading');
  const statusEl = el<HTMLElement>('status');
  const cardEl = el<HTMLElement>('card');
  const cardDrag = el<HTMLElement>('card-drag');

  const guideDom: TourGuideElements = {
    card: cardEl,
    cardClose: el<HTMLButtonElement>('card-close'),
    cardKicker: el<HTMLElement>('card-kicker'),
    cardTitle: el<HTMLElement>('card-title'),
    cardText: el<HTMLElement>('card-text'),
    cardFacts: el<HTMLDListElement>('card-facts'),
    tourControls: el<HTMLElement>('tour-controls'),
    tourBar: el<HTMLElement>('tour-bar'),
    tourPrev: el<HTMLButtonElement>('tour-prev'),
    tourProgress: el<HTMLElement>('tour-progress'),
    tourNext: el<HTMLButtonElement>('tour-next'),
  };

  // Parse URL hash state once on boot
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const rawMode = hashParams.get('mode');
  const rawLegacyTime = hashParams.get('t');
  let initialMode: TimeMode = 'day';
  if (isTimeMode(rawMode)) {
    initialMode = rawMode;
  } else if (rawLegacyTime !== null && rawLegacyTime.trim() !== '') {
    const h = Number(rawLegacyTime);
    if (Number.isFinite(h) && (h >= 20 || h < 6)) {
      initialMode = 'night';
    }
  }

  const rawDrag = hashParams.get('drag');
  const initialDragMode: DragMode = isDragMode(rawDrag) ? rawDrag : 'pan';

  const rawBaechle = hashParams.get('b');
  const initialBaechle = rawBaechle === '1' || rawBaechle === 'true';

  const eyeTuple = parseTuple3(hashParams.get('eye'));
  const targetTuple = parseTuple3(hashParams.get('at'));

  const requestedStop = hashParams.get('stop');
  const validStopId =
    requestedStop && stops.some((s) => s.id === requestedStop) ? requestedStop : null;

  let currentMode: TimeMode = initialMode;
  let currentDragMode: DragMode = initialDragMode;
  let currentCategory: PlaceCategory = 'all';
  let currentBaechle = initialBaechle;
  let currentActiveStop: string | null = validStopId;
  let hashSyncTimer: number | null = null;
  let copyTimer: number | null = null;

  const placeButtons = new Map<string, HTMLButtonElement>();
  const stopById = new Map<string, TourStop>();
  const pins: PinEntry[] = [];

  for (const stop of stops) {
    stopById.set(stop.id, stop);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'place-btn';
    btn.dataset.stopId = stop.id;
    btn.dataset.category = stop.category;
    btn.textContent = stop.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      callbacks.onSelectStop(stop.id);
    });
    placesNav.appendChild(btn);
    placeButtons.set(stop.id, btn);

    if (stop.tag) {
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'pin';
      pinBtn.textContent = stop.pinLabel ?? stop.label;
      pinBtn.addEventListener('click', () => {
        callbacks.onSelectStop(stop.id);
      });
      labelsLayer.appendChild(pinBtn);
      pins.push({
        stop,
        worldPos: new THREE.Vector3(stop.tag[0], stop.tag[1], stop.tag[2]),
        button: pinBtn,
        priority: stop.id === 'minster' || stop.id === 'hauptbahnhof' ? 3 : 1,
      });
    }
  }

  const buildShareHash = (includeCamera: boolean): string => {
    const params = new URLSearchParams();
    params.set('mode', currentMode);
    if (currentDragMode !== 'pan') {
      params.set('drag', currentDragMode);
    }
    if (currentBaechle) params.set('b', '1');
    if (currentActiveStop && currentActiveStop !== 'overview') {
      params.set('stop', currentActiveStop);
    }
    if (includeCamera) {
      const view = cameraCtrl.getViewState();
      params.set('eye', view.eye.join(','));
      params.set('at', view.target.join(','));
    }
    return `#${params.toString()}`;
  };

  const syncHash = (includeCamera = false): void => {
    const nextHash = buildShareHash(includeCamera);
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  };

  const scheduleHashSync = (): void => {
    if (hashSyncTimer !== null) {
      window.clearTimeout(hashSyncTimer);
    }
    hashSyncTimer = window.setTimeout(() => {
      hashSyncTimer = null;
      syncHash(false);
    }, 150);
  };

  const updatePressedGroup = (container: HTMLElement, activeValue: string): void => {
    const buttons = container.querySelectorAll<HTMLButtonElement>('button[value]');
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.value === activeValue ? 'true' : 'false');
    });
  };

  const applyCategoryFilter = (cat: PlaceCategory): void => {
    currentCategory = cat;
    const tabs = placeCatsGroup.querySelectorAll<HTMLButtonElement>('button[value]');
    tabs.forEach((tab) => {
      tab.setAttribute('aria-selected', tab.value === cat ? 'true' : 'false');
    });
    for (const [id, btn] of placeButtons.entries()) {
      const stop = stopById.get(id);
      const show = cat === 'all' || stop?.category === cat;
      btn.classList.toggle('is-hidden', !show);
    }
    if (hudPanel.classList.contains('is-collapsed')) {
      hudPanel.classList.remove('is-collapsed');
      dockToggle.setAttribute('aria-expanded', 'true');
      dockToggle.textContent = '▾';
    }
  };

  // Draggable Story Card (#card) so user can place it anywhere on screen
  let draggingCard = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let cardStartLeft = 0;
  let cardStartTop = 0;

  const onCardPointerDown = (event: PointerEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;
    const rect = cardEl.getBoundingClientRect();
    draggingCard = true;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    cardStartLeft = rect.left;
    cardStartTop = rect.top;
    cardEl.style.left = `${rect.left}px`;
    cardEl.style.top = `${rect.top}px`;
    cardEl.style.right = 'auto';
    cardDrag.setPointerCapture(event.pointerId);
  };

  const onCardPointerMove = (event: PointerEvent): void => {
    if (!draggingCard) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    const maxLeft = Math.max(8, window.innerWidth - cardEl.offsetWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - cardEl.offsetHeight - 8);
    const nextLeft = Math.max(8, Math.min(maxLeft, cardStartLeft + dx));
    const nextTop = Math.max(8, Math.min(maxTop, cardStartTop + dy));
    cardEl.style.left = `${nextLeft}px`;
    cardEl.style.top = `${nextTop}px`;
  };

  const onCardPointerUp = (event: PointerEvent): void => {
    if (!draggingCard) return;
    draggingCard = false;
    if (cardDrag.hasPointerCapture(event.pointerId)) {
      cardDrag.releasePointerCapture(event.pointerId);
    }
  };

  cardDrag.addEventListener('pointerdown', onCardPointerDown);
  cardDrag.addEventListener('pointermove', onCardPointerMove);
  cardDrag.addEventListener('pointerup', onCardPointerUp);
  cardDrag.addEventListener('pointercancel', onCardPointerUp);

  // Dock collapse / expand toggle
  const onDockToggle = (): void => {
    const collapsed = hudPanel.classList.toggle('is-collapsed');
    dockToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    dockToggle.textContent = collapsed ? '▴' : '▾';
  };
  dockToggle.addEventListener('click', onDockToggle);

  const onDayNightClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('button[value]');
    if (!btn || !isTimeMode(btn.value)) return;
    currentMode = btn.value;
    updatePressedGroup(dayNightGroup, currentMode);
    callbacks.onModeChange(currentMode);
    scheduleHashSync();
  };
  dayNightGroup.addEventListener('click', onDayNightClick);

  const onDragModeClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('button[value]');
    if (!btn || !isDragMode(btn.value)) return;
    currentDragMode = btn.value;
    updatePressedGroup(dragModeGroup, currentDragMode);
    callbacks.onDragModeChange(currentDragMode);
    scheduleHashSync();
  };
  dragModeGroup.addEventListener('click', onDragModeClick);

  const onPlaceCatClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('button[value]');
    if (!btn || !isPlaceCategory(btn.value)) return;
    applyCategoryFilter(btn.value);
  };
  placeCatsGroup.addEventListener('click', onPlaceCatClick);

  const onTourClick = (): void => {
    dismissGuide();
    callbacks.onToggleTour();
  };
  tourBtn.addEventListener('click', onTourClick);

  const GUIDE_SEEN_KEY = 'freiburg_guide_seen';
  const setGuideOpen = (open: boolean): void => {
    guideTip.hidden = !open;
    helpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  const dismissGuide = (): void => {
    setGuideOpen(false);
    try {
      window.localStorage.setItem(GUIDE_SEEN_KEY, '1');
    } catch {
      // ignore storage restriction
    }
  };
  const onHelpClick = (): void => {
    setGuideOpen(guideTip.hidden);
  };
  const onGuideStartTour = (): void => {
    dismissGuide();
    callbacks.onToggleTour();
  };
  helpBtn.addEventListener('click', onHelpClick);
  guideDismiss.addEventListener('click', dismissGuide);
  guideOk.addEventListener('click', dismissGuide);
  guideStartTour.addEventListener('click', onGuideStartTour);

  const onPlacesPrev = (): void => {
    placesNav.scrollBy({ left: -240, behavior: 'smooth' });
  };
  const onPlacesNext = (): void => {
    placesNav.scrollBy({ left: 240, behavior: 'smooth' });
  };
  placesPrev.addEventListener('click', onPlacesPrev);
  placesNext.addEventListener('click', onPlacesNext);

  let seenGuide = false;
  try {
    seenGuide = window.localStorage.getItem(GUIDE_SEEN_KEY) === '1';
  } catch {
    seenGuide = false;
  }
  if (!seenGuide && !validStopId && !(eyeTuple && targetTuple)) {
    setGuideOpen(true);
  }

  const onLifeChange = (): void => {
    callbacks.onLifeToggle(lifeToggle.checked);
  };
  lifeToggle.addEventListener('change', onLifeChange);

  const onBaechleChange = (): void => {
    currentBaechle = baechleToggle.checked;
    sharedUniforms.baechleGlow.value = currentBaechle ? 1 : 0;
    callbacks.onBaechleToggle(currentBaechle);
    scheduleHashSync();
  };
  baechleToggle.addEventListener('change', onBaechleChange);

  const onShowcaseClick = (): void => {
    dismissGuide();
    callbacks.onShowcase?.();
  };
  showcaseBtn.addEventListener('click', onShowcaseClick);

  const onShareClick = async (): Promise<void> => {
    const fullHash = buildShareHash(true);
    window.history.replaceState(null, '', fullHash);
    const shareUrl = window.location.href;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (copyTimer !== null) window.clearTimeout(copyTimer);
    shareBtn.textContent = copied ? 'Copied' : 'Ready';
    shareBtn.classList.add('is-copied');
    copyTimer = window.setTimeout(() => {
      shareBtn.textContent = 'Share';
      shareBtn.classList.remove('is-copied');
      copyTimer = null;
    }, 1800);
  };
  shareBtn.addEventListener('click', () => {
    void onShareClick();
  });

  // Sync initial DOM state
  updatePressedGroup(dayNightGroup, currentMode);
  updatePressedGroup(dragModeGroup, currentDragMode);
  applyCategoryFilter(currentCategory);
  baechleToggle.checked = initialBaechle;
  sharedUniforms.baechleGlow.value = initialBaechle ? 1 : 0;

  const projVec = new THREE.Vector3();
  const placedBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  let lastLabelKey = '';

  return {
    guideDom,

    getInitialState() {
      return {
        mode: initialMode,
        dragMode: initialDragMode,
        baechleGlow: initialBaechle,
        eye: eyeTuple,
        target: targetTuple,
        stopId: validStopId,
      };
    },

    setActiveStop(stopId) {
      currentActiveStop = stopId;
      for (const [id, btn] of placeButtons.entries()) {
        const active = id === stopId;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) {
          btn.setAttribute('aria-current', 'true');
        } else {
          btn.removeAttribute('aria-current');
        }
        btn.classList.toggle('is-active', active);
      }
      for (const pin of pins) {
        pin.button.classList.toggle('is-active', pin.stop.id === stopId);
      }
      scheduleHashSync();
    },

    setTourPlaying(playing) {
      tourBtn.classList.toggle('is-playing', playing);
      tourBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      tourBtn.textContent = playing ? '❚❚ Pause Tour' : '▶ Guided Tour';
    },

    setMode(mode, sync = false) {
      currentMode = mode;
      updatePressedGroup(dayNightGroup, mode);
      if (sync) syncHash(false);
    },

    getMode() {
      return currentMode;
    },

    setDragMode(mode, sync = false) {
      currentDragMode = mode;
      updatePressedGroup(dragModeGroup, mode);
      if (sync) syncHash(false);
    },

    setBaechle(active, sync = false) {
      currentBaechle = active;
      baechleToggle.checked = active;
      sharedUniforms.baechleGlow.value = active ? 1 : 0;
      if (sync) syncHash(false);
    },

    getBaechle() {
      return currentBaechle;
    },

    setStatus(message) {
      statusEl.textContent = message;
    },

    hideLoading() {
      loadingOverlay.classList.add('is-hidden');
    },

    updateLabels(camera) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw === 0 || vh === 0) return;

      const camKey = `${vw}x${vh}|${currentCategory}|${currentActiveStop ?? ''}|${camera.position.x.toFixed(1)},${camera.position.y.toFixed(1)},${camera.position.z.toFixed(1)}|${camera.quaternion.x.toFixed(4)},${camera.quaternion.y.toFixed(4)},${camera.quaternion.z.toFixed(4)}`;
      if (camKey === lastLabelKey) return;
      lastLabelKey = camKey;

      const candidates: {
        pin: PinEntry;
        sx: number;
        sy: number;
        dist: number;
        score: number;
      }[] = [];

      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        const isActive = pin.stop.id === currentActiveStop;
        const isCatHidden =
          currentCategory !== 'all' && pin.stop.category !== currentCategory && !isActive;

        if (isCatHidden) {
          pin.button.classList.add('is-hidden');
          continue;
        }

        const dist = camera.position.distanceTo(pin.worldPos);
        const maxVisDist = isActive ? 13500 : pin.stop.category === 'campus' ? 8500 : 6200;

        projVec.copy(pin.worldPos).project(camera);
        const behind = projVec.z > 1 || projVec.z < -1;
        const sx = (projVec.x * 0.5 + 0.5) * vw;
        const sy = (-projVec.y * 0.5 + 0.5) * vh;
        const outOfView = sx < -80 || sx > vw + 80 || sy < -40 || sy > vh + 40;

        if (behind || outOfView || dist > maxVisDist) {
          pin.button.classList.add('is-hidden');
          continue;
        }

        const score = (isActive ? 1e6 : 0) + pin.priority * 1000 - dist * 0.1;
        candidates.push({ pin, sx, sy, dist, score });
      }

      candidates.sort((a, b) => b.score - a.score);
      placedBoxes.length = 0;

      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const halfW = 62;
        const halfH = 15;
        const x0 = c.sx - halfW;
        const x1 = c.sx + halfW;
        const y0 = c.sy - halfH;
        const y1 = c.sy + halfH;

        let overlaps = false;
        if (c.pin.stop.id !== currentActiveStop) {
          for (let j = 0; j < placedBoxes.length; j++) {
            const b = placedBoxes[j];
            if (x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0) {
              overlaps = true;
              break;
            }
          }
        }

        if (overlaps) {
          c.pin.button.classList.add('is-hidden');
          continue;
        }

        placedBoxes.push({ x0, y0, x1, y1 });
        c.pin.button.classList.remove('is-hidden');
        c.pin.button.style.transform = `translate3d(${Math.round(c.sx)}px, ${Math.round(c.sy)}px, 0) translate(-50%, -100%)`;
        c.pin.button.style.opacity = String(THREE.MathUtils.clamp(1.2 - c.dist / 9500, 0.72, 1));
      }
    },

    dispose() {
      cardDrag.removeEventListener('pointerdown', onCardPointerDown);
      cardDrag.removeEventListener('pointermove', onCardPointerMove);
      cardDrag.removeEventListener('pointerup', onCardPointerUp);
      cardDrag.removeEventListener('pointercancel', onCardPointerUp);
      dockToggle.removeEventListener('click', onDockToggle);
      helpBtn.removeEventListener('click', onHelpClick);
      guideDismiss.removeEventListener('click', dismissGuide);
      guideOk.removeEventListener('click', dismissGuide);
      guideStartTour.removeEventListener('click', onGuideStartTour);
      placesPrev.removeEventListener('click', onPlacesPrev);
      placesNext.removeEventListener('click', onPlacesNext);
      dayNightGroup.removeEventListener('click', onDayNightClick);
      dragModeGroup.removeEventListener('click', onDragModeClick);
      placeCatsGroup.removeEventListener('click', onPlaceCatClick);
      tourBtn.removeEventListener('click', onTourClick);
      lifeToggle.removeEventListener('change', onLifeChange);
      baechleToggle.removeEventListener('change', onBaechleChange);
      showcaseBtn.removeEventListener('click', onShowcaseClick);
      if (hashSyncTimer !== null) window.clearTimeout(hashSyncTimer);
      if (copyTimer !== null) window.clearTimeout(copyTimer);
    },
  };
}
