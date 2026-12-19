import * as THREE from 'three';
import type { CityCameraController } from '../core/camera';
import type { TerrainSampler, TimeMode } from '../types/city';

export interface ShowcaseOptions {
  canvas: HTMLCanvasElement;
  cameraCtrl: CityCameraController;
  heightAt: TerrainSampler;
  setMode: (mode: TimeMode, instant?: boolean) => void;
  setBaechle: (active: boolean) => void;
  getMode: () => TimeMode;
  getBaechle: () => boolean;
  onStart?: () => void;
  onStop?: () => void;
}

export interface ShowcaseStartOptions {
  record?: boolean;
  loop?: boolean;
}

export interface ShowcaseController {
  start(opts?: ShowcaseStartOptions): void;
  stop(): void;
  isPlaying(): boolean;
  update(dt: number): boolean;
  dispose(): void;
}

interface Shot {
  startSec: number;
  endSec: number;
  eyeCurve: THREE.CatmullRomCurve3;
  targetCurve: THREE.CatmullRomCurve3;
  night?: boolean;
  baechle?: boolean;
}

const DURATION_SEC = 32;
const OUTPUT_FILENAME = 'freiburg-3d-showcase-60fps.webm';

function smoothBlend(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const eased = clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
  return 0.72 * eased + 0.28 * clamped;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export function createShowcaseDirector(options: ShowcaseOptions): ShowcaseController {
  const {
    canvas,
    cameraCtrl,
    heightAt,
    setMode,
    setBaechle,
    getMode,
    getBaechle,
    onStart,
    onStop,
  } = options;

  const pill = document.getElementById('showcase-pill');
  const pillText = document.getElementById('showcase-pill-text');
  const stopBtn = document.getElementById('showcase-stop');

  const pt = (x: number, yOffset: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(x, heightAt(x, z) + yOffset, z);

  const curve = (points: THREE.Vector3[]): THREE.CatmullRomCurve3 =>
    new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);

  const shots: Shot[] = [
    // 1) Sweeping Day aerial panorama over Freiburg im Breisgau & Black Forest (0-7s)
    {
      startSec: 0,
      endSec: 7,
      night: false,
      baechle: false,
      eyeCurve: curve([
        pt(-1350, 560, 1150),
        pt(-780, 420, 920),
        pt(-220, 310, 620),
        pt(380, 250, 340),
      ]),
      targetCurve: curve([
        pt(40, 40, 80),
        pt(140, 55, 60),
        pt(260, 60, 80),
        pt(40, 45, 60),
      ]),
    },
    // 2) Low glide past Freiburger Münster, narrow Altstadt Bächle & Kaiser-Joseph-Straße VAG trams (7-13s)
    {
      startSec: 7,
      endSec: 13,
      night: false,
      baechle: false,
      eyeCurve: curve([
        pt(195, 110, -45),
        pt(70, 88, 115),
        pt(-65, 74, 195),
        pt(-245, 82, 130),
      ]),
      targetCurve: curve([
        pt(0.6, 58, 39.1),
        pt(125, 10, 175),
        pt(-140, 14, 190),
        pt(-215, 18, 195),
      ]),
    },
    // 3) Orbiting sweep over Hauptbahnhof ICE trains & University / Mensa Rempartstraße (13-19s)
    {
      startSec: 13,
      endSec: 19,
      night: false,
      baechle: false,
      eyeCurve: curve([
        pt(-960, 150, -290),
        pt(-910, 125, 10),
        pt(-680, 115, 260),
        pt(-350, 120, 420),
      ]),
      targetCurve: curve([
        pt(-743.8, 14, -231.9),
        pt(-660, 16, -40),
        pt(-539.6, 20, 179.7),
        pt(-428.3, 14, 352.2),
      ]),
    },
    // 4) Smooth Day -> Night transition over Martinstor & Münster (19-25s)
    {
      startSec: 19,
      endSec: 25,
      night: true,
      baechle: true,
      eyeCurve: curve([
        pt(-390, 115, 320),
        pt(-210, 105, 290),
        pt(-95, 118, 145),
        pt(-130, 135, -85),
      ]),
      targetCurve: curve([
        pt(-242.7, 26, 242.8),
        pt(-140, 24, 160),
        pt(0.6, 52, 39.1),
        pt(0.6, 64, 39.1),
      ]),
    },
    // 5) Night flyover across Technical Faculty, Flugplatz planes, StuSie & Vauban (25-32s)
    {
      startSec: 25,
      endSec: 32,
      night: true,
      baechle: true,
      eyeCurve: curve([
        pt(-1140, 165, -2950),
        pt(-1560, 185, -1850),
        pt(-2650, 220, -1050),
        pt(-2250, 280, 900),
        pt(-1720, 190, 2480),
      ]),
      targetCurve: curve([
        pt(-1325.0, 12, -2740.0),
        pt(-1280.4, 18, -1862.7),
        pt(-2475.9, 16, -1359.1),
        pt(-2100, 20, 400),
        pt(-1911.3, 16, 2223.5),
      ]),
    },
  ];

  let active = false;
  let recording = false;
  let looping = false;
  let elapsedSec = 0;
  let lastShotIndex = -1;
  let prevMode: TimeMode = 'day';
  let prevBaechle = false;

  let recorder: MediaRecorder | null = null;
  let mediaStream: MediaStream | null = null;
  let recordedChunks: Blob[] = [];

  const tmpEye = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();

  const updatePill = (): void => {
    if (!pill || !pillText) return;
    if (!active) {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    pill.classList.toggle('is-recording', recording);
    const sec = Math.min(DURATION_SEC, Math.floor(elapsedSec));
    if (recording) {
      pillText.textContent = `Recording 60 FPS Showcase · ${sec}s / ${DURATION_SEC}s`;
    } else {
      pillText.textContent = `60 FPS Showcase · ${sec}s / ${DURATION_SEC}s`;
    }
  };

  const cleanupRecorder = (): void => {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
    recorder = null;
  };

  const beginRecording = (): void => {
    const captureFn = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream;
    if (typeof captureFn !== 'function' || typeof MediaRecorder === 'undefined') {
      recording = false;
      return;
    }
    try {
      const stream = captureFn.call(canvas, 60);
      const mimeType = pickSupportedMimeType();
      const recOptions: MediaRecorderOptions = { videoBitsPerSecond: 16_000_000 };
      if (mimeType) recOptions.mimeType = mimeType;

      const mr = new MediaRecorder(stream, recOptions);
      recordedChunks = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunks.push(ev.data);
        }
      };
      mr.onstop = () => {
        if (recordedChunks.length > 0) {
          const blob = new Blob(recordedChunks, { type: mimeType || 'video/webm' });
          triggerDownload(blob, OUTPUT_FILENAME);
        }
        recordedChunks = [];
        cleanupRecorder();
      };
      mr.start(250);
      mediaStream = stream;
      recorder = mr;
      recording = true;
    } catch (err) {
      console.warn('MediaRecorder showcase capture unavailable:', err);
      recording = false;
      cleanupRecorder();
    }
  };

  const applyShotPose = (tSec: number): void => {
    let shotIdx = shots.length - 1;
    for (let i = 0; i < shots.length; i++) {
      if (tSec < shots[i].endSec) {
        shotIdx = i;
        break;
      }
    }

    const shot = shots[shotIdx];
    if (shotIdx !== lastShotIndex) {
      lastShotIndex = shotIdx;
      const instant = shotIdx === 0;
      if (shot.night !== undefined) {
        setMode(shot.night ? 'night' : 'day', instant);
      }
      if (shot.baechle !== undefined) {
        setBaechle(shot.baechle);
      }
    }

    const span = Math.max(0.001, shot.endSec - shot.startSec);
    const localT = smoothBlend((tSec - shot.startSec) / span);
    shot.eyeCurve.getPoint(localT, tmpEye);
    shot.targetCurve.getPoint(localT, tmpTarget);

    const safeEyeY = Math.max(tmpEye.y, heightAt(tmpEye.x, tmpEye.z) + 18);
    cameraCtrl.jumpTo([tmpEye.x, safeEyeY, tmpEye.z], [tmpTarget.x, tmpTarget.y, tmpTarget.z]);
  };

  const stop = (): void => {
    if (!active) return;
    active = false;
    looping = false;
    lastShotIndex = -1;

    document.body.classList.remove('is-cinema');
    updatePill();

    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecorder();
    }
    recording = false;

    setMode(prevMode, false);
    setBaechle(prevBaechle);
    onStop?.();
  };

  const start = (opts: ShowcaseStartOptions = {}): void => {
    if (active) {
      stop();
    }

    prevMode = getMode();
    prevBaechle = getBaechle();
    looping = Boolean(opts.loop);
    elapsedSec = 0;
    lastShotIndex = -1;
    active = true;

    onStart?.();
    document.body.classList.add('is-cinema');
    cameraCtrl.setAutoRotate(false);

    applyShotPose(0);
    if (opts.record) {
      beginRecording();
    } else {
      recording = false;
    }
    updatePill();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (active && e.key === 'Escape') {
      e.preventDefault();
      stop();
    }
  };

  const onStopClick = (): void => {
    stop();
  };

  window.addEventListener('keydown', onKeyDown);
  stopBtn?.addEventListener('click', onStopClick);

  return {
    start,
    stop,
    isPlaying: () => active,
    update(dt: number) {
      if (!active) return false;
      elapsedSec += Math.min(0.05, Math.max(0, dt));

      if (elapsedSec >= DURATION_SEC) {
        if (looping && !recording) {
          elapsedSec %= DURATION_SEC;
          lastShotIndex = -1;
        } else {
          stop();
          return false;
        }
      }

      applyShotPose(elapsedSec);
      updatePill();
      return true;
    },
    dispose() {
      stop();
      window.removeEventListener('keydown', onKeyDown);
      stopBtn?.removeEventListener('click', onStopClick);
    },
  };
}
