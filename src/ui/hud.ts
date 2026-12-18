import * as THREE from 'three';
import type { CityCameraController } from '../core/camera';
import type { TourGuideElements } from '../tour/guide';
import type { SharedUniforms, TourStop, WeatherPreset } from '../types/city';

export interface InitialHashState {
  stopId: string | null;
  timeHours: number;
  weather: WeatherPreset;
  baechleGlow: boolean;
  eye: [number, number, number] | null;
  target: [number, number, number] | null;
}

export interface HudCallbacks {
  onSelectStop(id: string): void;
  onToggleTour(): void;
  onTimeChange(hours: number): void;
  onWeatherChange(preset: WeatherPreset): void;
  onLifeToggle(visible: boolean): void;
  onBaechleToggle(active: boolean): void;
}

export interface HudController {
  readonly guideDom: TourGuideElements;
  getInitialState(): InitialHashState;
  setActiveStop(stopId: string | null): void;
  setTourPlaying(playing: boolean): void;
  setTime(hours: number, syncHash?: boolean): void;
  setWeather(preset: WeatherPreset, syncHash?: boolean): void;
  setBaechle(active: boolean, syncHash?: boolean): void;
  isDayPlaying(): boolean;
  setDayPlaying(playing: boolean): void;
  setStatus(message: string): void;
  hideLoading(): void;
  updateLabels(camera: THREE.PerspectiveCamera): void;
  syncHashNow(): void;
}

interface PinEntry {
  stopId: string;
  worldPos: THREE.Vector3;
  button: HTMLButtonElement;
  lastX: number;
  lastY: number;
  visible: boolean;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required DOM element "#${id}"`);
  }
  return node as T;
}

function formatClock(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  const totalMinutes = Math.round(wrapped * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function parseTuple3(raw: string | null): [number, number, number] | null {
  if (!raw) return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return [parts[0], parts[1], parts[2]];
}

function isWeatherPreset(value: string | null): value is WeatherPreset {
  return value === 'clear' || value === 'rain' || value === 'snow' || value === 'fog';
}

export function createHud(
  stops: TourStop[],
  uniforms: SharedUniforms,
  cameraCtrl: CityCameraController,
  callbacks: HudCallbacks
): HudController {
  const labelsLayer = el<HTMLElement>('labels');
  const placesNav = el<HTMLElement>('places');
  const tourBtn = el<HTMLButtonElement>('tour');
  const lifeToggle = el<HTMLInputElement>('life-toggle');
  const baechleToggle = el<HTMLInputElement>('baechle-toggle');
  const weatherGroup = el<HTMLElement>('weather');
  const playDayBtn = el<HTMLButtonElement>('play-day');
  const timeSlider = el<HTMLInputElement>('time-slider');
  const clockOut = el<HTMLOutputElement>('clock');
  const shareBtn = el<HTMLButtonElement>('share-btn');
  const loadingOverlay = el<HTMLElement>('loading');
  const statusEl = el<HTMLElement>('status');

  const guideDom: TourGuideElements = {
    card: el<HTMLElement>('card'),
    cardClose: el<HTMLButtonElement>('card-close'),
    cardKicker: el<HTMLElement>('card-kicker'),
    cardTitle: el<HTMLElement>('card-title'),
    cardText: el<HTMLElement>('card-text'),
    cardFacts: el<HTMLElement>('card-facts'),
    tourControls: el<HTMLElement>('tour-controls'),
    tourBar: el<HTMLElement>('tour-bar'),
    tourPrev: el<HTMLButtonElement>('tour-prev'),
    tourProgress: el<HTMLElement>('tour-progress'),
    tourNext: el<HTMLButtonElement>('tour-next'),
  };

  // Parse URL hash state once on boot
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const rawTimeStr = hashParams.get('t');
  const rawTime = rawTimeStr !== null && rawTimeStr.trim() !== '' ? Number(rawTimeStr) : NaN;
  const initialTime = Number.isFinite(rawTime)
    ? Math.max(0, Math.min(24, rawTime))
    : Number(timeSlider.value) || 16;

  const rawWeather = hashParams.get('w');
  const initialWeather: WeatherPreset = isWeatherPreset(rawWeather) ? rawWeather : 'clear';

  const rawBaechle = hashParams.get('b');
  const initialBaechle = rawBaechle === '1' || rawBaechle === 'true';

  const eyeTuple = parseTuple3(hashParams.get('eye'));
  const targetTuple = parseTuple3(hashParams.get('at'));

  const requestedStop = hashParams.get('stop');
  const validStop =
    requestedStop && stops.some((s) => s.id === requestedStop) ? requestedStop : null;
  const initialStopId = validStop ?? (eyeTuple && targetTuple ? null : stops[0]?.id ?? null);

  let currentStopId: string | null = initialStopId;
  let currentTime = initialTime;
  let currentWeather: WeatherPreset = initialWeather;
  let currentBaechle = initialBaechle;
  let dayPlaying = false;
  let hashSyncTimer = 0;
  let copyTimer = 0;

  const placeButtons = new Map<string, HTMLButtonElement>();
  for (const stop of stops) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'place-btn';
    btn.textContent = stop.label;
    btn.dataset.stop = stop.id;
    btn.addEventListener('click', () => {
      callbacks.onSelectStop(stop.id);
    });
    placesNav.appendChild(btn);
    placeButtons.set(stop.id, btn);
  }

  // Create floating 3D landmark pills for stops with tag coordinates
  const pins: PinEntry[] = [];
  for (const stop of stops) {
    if (!stop.tag) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pin';
    btn.textContent = stop.pinLabel ?? stop.label;
    btn.style.display = 'none';
    btn.addEventListener('click', () => {
      callbacks.onSelectStop(stop.id);
    });
    labelsLayer.appendChild(btn);

    pins.push({
      stopId: stop.id,
      worldPos: new THREE.Vector3(stop.tag[0], stop.tag[1], stop.tag[2]),
      button: btn,
      lastX: -9999,
      lastY: -9999,
      visible: false,
    });
  }

  const writeHash = (includeCamera: boolean): void => {
    const params = new URLSearchParams();
    if (currentStopId) {
      params.set('stop', currentStopId);
    }
    params.set('t', (Math.round(currentTime * 100) / 100).toString());
    params.set('w', currentWeather);
    if (currentBaechle) {
      params.set('b', '1');
    }
    if (includeCamera || !currentStopId) {
      const view = cameraCtrl.getViewState();
      params.set('eye', view.eye.join(','));
      params.set('at', view.target.join(','));
    }
    const nextHash = `#${params.toString()}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  };

  const scheduleHashSync = (): void => {
    if (hashSyncTimer !== 0) return;
    hashSyncTimer = window.setTimeout(() => {
      hashSyncTimer = 0;
      writeHash(false);
    }, 220);
  };

  const updateWeatherButtons = (preset: WeatherPreset): void => {
    const buttons = weatherGroup.querySelectorAll<HTMLButtonElement>('button[value]');
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', btn.value === preset ? 'true' : 'false');
    }
  };

  const updateStopHighlight = (stopId: string | null): void => {
    for (const [id, btn] of placeButtons) {
      if (id === stopId) {
        btn.setAttribute('aria-current', 'true');
      } else {
        btn.removeAttribute('aria-current');
      }
    }
    for (const pin of pins) {
      pin.button.classList.toggle('is-active', pin.stopId === stopId);
    }
  };

  // Wire HUD interactions
  tourBtn.addEventListener('click', () => {
    callbacks.onToggleTour();
  });

  lifeToggle.addEventListener('change', () => {
    callbacks.onLifeToggle(lifeToggle.checked);
  });

  baechleToggle.addEventListener('change', () => {
    currentBaechle = baechleToggle.checked;
    uniforms.baechleGlow.value = currentBaechle ? 1 : 0;
    callbacks.onBaechleToggle(currentBaechle);
    scheduleHashSync();
  });

  weatherGroup.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const btn = target.closest<HTMLButtonElement>('button[value]');
    if (!btn || !isWeatherPreset(btn.value)) return;
    currentWeather = btn.value;
    updateWeatherButtons(currentWeather);
    callbacks.onWeatherChange(currentWeather);
    scheduleHashSync();
  });

  timeSlider.addEventListener('input', () => {
    if (dayPlaying) {
      dayPlaying = false;
      playDayBtn.classList.remove('is-playing');
      playDayBtn.textContent = '▶';
      playDayBtn.setAttribute('aria-label', 'Play the day');
    }
    const val = Number(timeSlider.value);
    if (!Number.isFinite(val)) return;
    currentTime = val;
    clockOut.textContent = formatClock(val);
    callbacks.onTimeChange(val);
    scheduleHashSync();
  });

  playDayBtn.addEventListener('click', () => {
    dayPlaying = !dayPlaying;
    playDayBtn.classList.toggle('is-playing', dayPlaying);
    playDayBtn.textContent = dayPlaying ? '⏸' : '▶';
    playDayBtn.setAttribute('aria-label', dayPlaying ? 'Pause the day' : 'Play the day');
    if (!dayPlaying) {
      scheduleHashSync();
    }
  });

  shareBtn.addEventListener('click', () => {
    writeHash(true);
    const shareUrl = window.location.href;
    const markCopied = (): void => {
      shareBtn.textContent = 'Copied!';
      shareBtn.classList.add('is-copied');
      if (copyTimer !== 0) window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyTimer = 0;
        shareBtn.textContent = 'Link';
        shareBtn.classList.remove('is-copied');
      }, 1800);
    };

    if (navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(shareUrl).then(markCopied).catch(markCopied);
    } else {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
      markCopied();
    }
  });

  // Apply initial UI state
  timeSlider.value = String(currentTime);
  clockOut.textContent = formatClock(currentTime);
  updateWeatherButtons(currentWeather);
  baechleToggle.checked = currentBaechle;
  uniforms.baechleGlow.value = currentBaechle ? 1 : 0;
  updateStopHighlight(currentStopId);

  const tmpProjected = new THREE.Vector3();
  const tmpCamDir = new THREE.Vector3();
  const tmpToPin = new THREE.Vector3();

  return {
    guideDom,

    getInitialState() {
      return {
        stopId: initialStopId,
        timeHours: initialTime,
        weather: initialWeather,
        baechleGlow: initialBaechle,
        eye: eyeTuple,
        target: targetTuple,
      };
    },

    setActiveStop(stopId) {
      currentStopId = stopId;
      updateStopHighlight(stopId);
      scheduleHashSync();
    },

    setTourPlaying(playing) {
      tourBtn.classList.toggle('is-playing', playing);
      tourBtn.textContent = playing ? '⏸ Pause tour' : '▶ Guided tour';
    },

    setTime(hours, syncHash = false) {
      currentTime = ((hours % 24) + 24) % 24;
      timeSlider.value = String(currentTime);
      clockOut.textContent = formatClock(currentTime);
      if (syncHash) scheduleHashSync();
    },

    setWeather(preset, syncHash = false) {
      currentWeather = preset;
      updateWeatherButtons(preset);
      if (syncHash) scheduleHashSync();
    },

    setBaechle(active, syncHash = false) {
      currentBaechle = active;
      baechleToggle.checked = active;
      uniforms.baechleGlow.value = active ? 1 : 0;
      if (syncHash) scheduleHashSync();
    },

    isDayPlaying() {
      return dayPlaying;
    },

    setDayPlaying(playing) {
      dayPlaying = playing;
      playDayBtn.classList.toggle('is-playing', playing);
      playDayBtn.textContent = playing ? '⏸' : '▶';
      playDayBtn.setAttribute('aria-label', playing ? 'Pause the day' : 'Play the day');
    },

    setStatus(message) {
      statusEl.textContent = message;
    },

    hideLoading() {
      loadingOverlay.classList.add('is-hidden');
    },

    updateLabels(camera) {
      const width = window.innerWidth;
      const height = window.innerHeight;
      camera.getWorldDirection(tmpCamDir);

      for (const pin of pins) {
        tmpToPin.subVectors(pin.worldPos, camera.position);
        const inFront = tmpToPin.dot(tmpCamDir) > 0;
        if (!inFront) {
          if (pin.visible) {
            pin.visible = false;
            pin.button.style.display = 'none';
          }
          continue;
        }

        tmpProjected.copy(pin.worldPos).project(camera);
        if (tmpProjected.z > 1 || tmpProjected.z < -1) {
          if (pin.visible) {
            pin.visible = false;
            pin.button.style.display = 'none';
          }
          continue;
        }

        const sx = (tmpProjected.x * 0.5 + 0.5) * width;
        const sy = (-tmpProjected.y * 0.5 + 0.5) * height;
        const onScreen = sx >= -40 && sx <= width + 40 && sy >= -20 && sy <= height + 40;

        if (!onScreen) {
          if (pin.visible) {
            pin.visible = false;
            pin.button.style.display = 'none';
          }
          continue;
        }

        if (!pin.visible) {
          pin.visible = true;
          pin.button.style.display = 'inline-flex';
        }

        if (Math.abs(sx - pin.lastX) > 0.25 || Math.abs(sy - pin.lastY) > 0.25) {
          pin.lastX = sx;
          pin.lastY = sy;
          pin.button.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }
    },

    syncHashNow() {
      writeHash(false);
    },
  };
}
