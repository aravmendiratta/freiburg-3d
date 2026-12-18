import type { CityCameraController } from '../core/camera';
import type { NotableBuilding, TerrainSampler, TourStop } from '../types/city';

const FLIGHT_MS = 3200;
const DWELL_MS = 9000;
const TOTAL_STEP_MS = FLIGHT_MS + DWELL_MS;

export interface TourGuideElements {
  card: HTMLElement;
  cardClose: HTMLButtonElement;
  cardKicker: HTMLElement;
  cardTitle: HTMLElement;
  cardText: HTMLElement;
  cardFacts: HTMLElement;
  tourControls: HTMLElement;
  tourBar: HTMLElement;
  tourPrev: HTMLButtonElement;
  tourProgress: HTMLElement;
  tourNext: HTMLButtonElement;
}

export interface TourGuideOptions {
  stops: TourStop[];
  camera: CityCameraController;
  heightAt: TerrainSampler;
  dom: TourGuideElements;
  onStateChange?: (state: { activeStopId: string | null; playing: boolean }) => void;
}

export interface TourGuide {
  goToStop(id: string, opts?: { durationMs?: number; startPlaying?: boolean }): void;
  showBuilding(building: NotableBuilding): void;
  startTour(): void;
  pauseTour(): void;
  toggleTour(): void;
  next(): void;
  prev(): void;
  closeCard(): void;
  isPlaying(): boolean;
  getActiveStopId(): string | null;
  update(dt: number): void;
  dispose(): void;
}

export function createTourGuide(options: TourGuideOptions): TourGuide {
  const { stops, camera, heightAt, dom, onStateChange } = options;

  let currentIndex = 0;
  let activeStopId: string | null = null;
  let cardMode: 'none' | 'stop' | 'building' = 'none';
  let playing = false;
  let stepElapsedMs = 0;
  let dwellStarted = false;
  let suppressInteractPause = false;

  const emitState = (): void => {
    camera.setArrowNavigationBlocked(cardMode === 'stop');
    onStateChange?.({ activeStopId, playing });
  };

  const renderFacts = (facts: [string, string][]): void => {
    dom.cardFacts.textContent = '';
    for (const [label, value] of facts) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      dom.cardFacts.append(dt, dd);
    }
  };

  const showStopCard = (stop: TourStop, index: number): void => {
    cardMode = 'stop';
    activeStopId = stop.id;
    currentIndex = index;

    dom.cardKicker.textContent = stop.kicker;
    dom.cardTitle.textContent = stop.title;
    dom.cardText.textContent = stop.text;
    renderFacts(stop.facts);

    dom.tourControls.hidden = false;
    dom.tourProgress.textContent = `${index + 1} / ${stops.length}`;
    dom.tourBar.style.width = playing ? '0%' : '100%';
    dom.card.hidden = false;
    emitState();
  };

  const goToIndex = (index: number, durationMs: number, keepPlaying: boolean): void => {
    if (stops.length === 0) return;
    const wrapped = ((index % stops.length) + stops.length) % stops.length;
    const stop = stops[wrapped];

    playing = keepPlaying;
    stepElapsedMs = 0;
    dwellStarted = false;

    showStopCard(stop, wrapped);

    suppressInteractPause = true;
    void camera.flyTo(stop.eye, stop.target, durationMs);
    suppressInteractPause = false;
  };

  const pauseTourInternal = (): void => {
    if (!playing) return;
    playing = false;
    camera.setAutoRotate(false);
    if (cardMode === 'stop') {
      dom.tourBar.style.width = '100%';
    }
    emitState();
  };

  const closeCardInternal = (): void => {
    playing = false;
    dwellStarted = false;
    cardMode = 'none';
    activeStopId = null;
    camera.setAutoRotate(false);
    dom.card.hidden = true;
    dom.tourControls.hidden = true;
    emitState();
  };

  const unsubscribeInteract = camera.onUserInteract(() => {
    if (!suppressInteractPause) {
      pauseTourInternal();
    }
  });

  const onCloseClick = (): void => closeCardInternal();
  const onPrevClick = (): void => {
    const prevIdx = currentIndex - 1;
    goToIndex(prevIdx, playing ? FLIGHT_MS : 1800, playing);
  };
  const onNextClick = (): void => {
    const nextIdx = currentIndex + 1;
    goToIndex(nextIdx, playing ? FLIGHT_MS : 1800, playing);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }

    if (e.key === 'Escape') {
      if (cardMode !== 'none' || playing) {
        e.preventDefault();
        closeCardInternal();
      }
      return;
    }

    if (cardMode === 'stop') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onPrevClick();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onNextClick();
      }
    }
  };

  dom.cardClose.addEventListener('click', onCloseClick);
  dom.tourPrev.addEventListener('click', onPrevClick);
  dom.tourNext.addEventListener('click', onNextClick);
  window.addEventListener('keydown', onKeyDown);

  return {
    goToStop(id, opts) {
      const idx = stops.findIndex((s) => s.id === id);
      if (idx === -1) return;
      const startPlaying = opts?.startPlaying ?? false;
      const durationMs = opts?.durationMs ?? (startPlaying ? FLIGHT_MS : 1800);
      goToIndex(idx, durationMs, startPlaying);
    },

    showBuilding(building) {
      playing = false;
      dwellStarted = false;
      camera.setAutoRotate(false);

      cardMode = 'building';
      activeStopId = null;

      dom.cardKicker.textContent = building.category || 'Freiburg Architecture';
      dom.cardTitle.textContent = building.name;
      dom.cardText.textContent =
        'Notable structure in the City of Freiburg 3D building dataset. Orbit around the building or click another landmark to keep exploring.';

      const facts: [string, string][] = building.facts ? [...building.facts] : [];
      const hasHeightFact = facts.some(([k]) => k.toLowerCase().includes('height'));
      if (!hasHeightFact && building.h > 0) {
        facts.unshift(['Roof Height', `~${Math.round(building.h)} m`]);
      }
      renderFacts(facts);

      dom.tourControls.hidden = true;
      dom.card.hidden = false;
      emitState();

      const groundY = heightAt(building.x, building.z);
      const focusY = groundY + Math.max(8, building.h * 0.45);
      const standOff = Math.max(85, Math.min(240, building.r * 2.6 + building.h * 1.4));
      suppressInteractPause = true;
      void camera.flyTo(
        [building.x - standOff * 0.7, groundY + standOff * 0.65 + building.h * 0.35, building.z + standOff * 0.75],
        [building.x, focusY, building.z],
        1500
      );
      suppressInteractPause = false;
    },

    startTour() {
      const startIdx = cardMode === 'stop' ? currentIndex : 0;
      goToIndex(startIdx, FLIGHT_MS, true);
    },

    pauseTour() {
      pauseTourInternal();
    },

    toggleTour() {
      if (playing) {
        pauseTourInternal();
      } else {
        const startIdx = cardMode === 'stop' ? currentIndex : 0;
        goToIndex(startIdx, FLIGHT_MS, true);
      }
    },

    next() {
      onNextClick();
    },

    prev() {
      onPrevClick();
    },

    closeCard() {
      closeCardInternal();
    },

    isPlaying() {
      return playing;
    },

    getActiveStopId() {
      return activeStopId;
    },

    update(dt) {
      if (!playing || stops.length === 0) return;

      stepElapsedMs += dt * 1000;
      const pct = Math.min(100, (stepElapsedMs / TOTAL_STEP_MS) * 100);
      dom.tourBar.style.width = `${pct.toFixed(2)}%`;

      if (!dwellStarted && stepElapsedMs >= FLIGHT_MS) {
        dwellStarted = true;
        camera.setAutoRotate(true, 0.042);
      }

      if (stepElapsedMs >= TOTAL_STEP_MS) {
        goToIndex(currentIndex + 1, FLIGHT_MS, true);
      }
    },

    dispose() {
      unsubscribeInteract();
      dom.cardClose.removeEventListener('click', onCloseClick);
      dom.tourPrev.removeEventListener('click', onPrevClick);
      dom.tourNext.removeEventListener('click', onNextClick);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}
