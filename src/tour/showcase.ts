import * as THREE from 'three';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { CityCameraController } from '../core/camera';
import type { TerrainSampler, TimeMode } from '../types/city';

export interface ShowcaseOptions {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  cameraCtrl: CityCameraController;
  heightAt: TerrainSampler;
  getBasePixelRatio: () => number;
  renderStep: (dt: number, targetPos: THREE.Vector3) => void;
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
  tag: string;
  title: string;
  subtitle: string;
  eyeCurve: THREE.CatmullRomCurve3;
  targetCurve: THREE.CatmullRomCurve3;
  night: boolean;
  baechle: boolean;
}

const FPS = 60;
const DURATION_SEC = 18.5;
const TOTAL_FRAMES = Math.round(DURATION_SEC * FPS);
const MP4_FILENAME = 'freiburg-3d-showcase-60fps.mp4';
const WEBM_FILENAME = 'freiburg-3d-showcase-60fps.webm';

function smoothBlend(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const eased =
    clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
  return 0.42 * eased + 0.58 * clamped;
}

function pickSupportedWebmMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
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
  }, 2000);
}

async function pickH264Config(width: number, height: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const codecs = ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
  for (const codec of codecs) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: 12_000_000,
      framerate: FPS,
      latencyMode: 'quality',
    };
    try {
      const res = await VideoEncoder.isConfigSupported(cfg);
      if (res.supported) return cfg;
    } catch {
      // try next codec profile
    }
  }
  return null;
}

function drawLowerThirdCaption(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  shot: Shot,
  tSec: number,
): void {
  const localT = tSec - shot.startSec;
  const remT = shot.endSec - tSec;
  const fade = Math.min(1, localT / 0.22, remT / 0.2);
  if (fade <= 0.02) return;

  const scale = w / 1920;
  const padX = Math.round(24 * scale);
  const boxH = Math.round(62 * scale);
  const bottomY = h - Math.round(36 * scale) - boxH;

  ctx.save();
  ctx.globalAlpha = fade;

  ctx.font = `600 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
  const tagW = ctx.measureText(shot.tag).width;
  ctx.font = `700 ${Math.round(25 * scale)}px "Barlow Semi Condensed", "Barlow", sans-serif`;
  const titleW = ctx.measureText(shot.title).width;
  ctx.font = `400 ${Math.round(16 * scale)}px "Barlow", sans-serif`;
  const subW = ctx.measureText(shot.subtitle).width;

  const gap = Math.round(16 * scale);
  const boxW = Math.min(w - Math.round(80 * scale), padX * 2 + tagW + titleW + subW + gap * 2 + 12 * scale);
  const leftX = Math.round((w - boxW) * 0.5);

  // Translucent dark lower-third pill
  ctx.fillStyle = 'rgba(14, 13, 12, 0.82)';
  ctx.strokeStyle = 'rgba(255, 248, 236, 0.2)';
  ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
  ctx.beginPath();
  ctx.roundRect(leftX, bottomY, boxW, boxH, Math.round(14 * scale));
  ctx.fill();
  ctx.stroke();

  // Terracotta editorial bar
  ctx.fillStyle = '#df6946';
  ctx.beginPath();
  ctx.roundRect(leftX, bottomY, Math.round(5 * scale), boxH, [Math.round(14 * scale), 0, 0, Math.round(14 * scale)]);
  ctx.fill();

  const cy = bottomY + boxH * 0.52;
  let cursorX = leftX + padX;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  ctx.fillStyle = '#df6946';
  ctx.font = `600 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
  ctx.fillText(shot.tag, cursorX, cy);
  cursorX += tagW + gap;

  ctx.fillStyle = '#fffcf7';
  ctx.font = `700 ${Math.round(25 * scale)}px "Barlow Semi Condensed", "Barlow", sans-serif`;
  ctx.fillText(shot.title, cursorX, cy);
  cursorX += titleW + gap;

  ctx.fillStyle = 'rgba(245, 239, 228, 0.72)';
  ctx.font = `400 ${Math.round(16 * scale)}px "Barlow", sans-serif`;
  ctx.fillText(shot.subtitle, cursorX, cy, leftX + boxW - padX - cursorX);

  ctx.restore();
}

export function createShowcaseDirector(options: ShowcaseOptions): ShowcaseController {
  const {
    canvas,
    renderer,
    camera,
    cameraCtrl,
    heightAt,
    getBasePixelRatio,
    renderStep,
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
  const capEl = document.getElementById('showcase-caption');
  const capTag = document.getElementById('showcase-cap-tag');
  const capTitle = document.getElementById('showcase-cap-title');
  const capSub = document.getElementById('showcase-cap-sub');

  const pt = (x: number, yOffset: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(x, heightAt(x, z) + yOffset, z);

  const curve = (points: THREE.Vector3[]): THREE.CatmullRomCurve3 =>
    new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);

  // Fast, punchy 18.5s LinkedIn & X/Twitter reel:
  // 0-2.8s Münster pan -> 2.8-8.0s quick Day highlights -> 8.0s Night wide panorama -> 12.2-18.5s quick Night pans
  const shots: Shot[] = [
    {
      startSec: 0,
      endSec: 2.8,
      night: false,
      baechle: false,
      tag: 'DAY · ALTSTADT',
      title: 'Freiburger Münster',
      subtitle: '116 m Red-Sandstone Gothic Spire',
      eyeCurve: curve([
        pt(-135, 118, -68),
        pt(-55, 114, -92),
        pt(58, 108, -72),
      ]),
      targetCurve: curve([
        pt(12, 58, 39.1),
        pt(8, 62, 39.1),
        pt(6, 56, 39.1),
      ]),
    },
    {
      startSec: 2.8,
      endSec: 4.5,
      night: false,
      baechle: false,
      tag: 'DAY · OLD TOWN',
      title: 'Bächle & VAG Trams',
      subtitle: 'Stone Street Canals · Kaiser-Joseph-Straße',
      eyeCurve: curve([
        pt(-105, 48, 25),
        pt(-155, 52, 130),
        pt(-205, 62, 225),
      ]),
      targetCurve: curve([
        pt(-130, 8, 95),
        pt(-170, 8, 175),
        pt(-235, 18, 240),
      ]),
    },
    {
      startSec: 4.5,
      endSec: 6.2,
      night: false,
      baechle: false,
      tag: 'DAY · TRANSIT',
      title: 'Freiburg Hauptbahnhof',
      subtitle: 'ICE Rail Hub & Stühlingerbrücke',
      eyeCurve: curve([
        pt(-920, 125, -40),
        pt(-875, 118, -145),
        pt(-810, 128, -280),
      ]),
      targetCurve: curve([
        pt(-744, 14, -180),
        pt(-744, 14, -232),
        pt(-744, 16, -290),
      ]),
    },
    {
      startSec: 6.2,
      endSec: 8.0,
      night: false,
      baechle: false,
      tag: 'DAY · CAMPUS',
      title: 'University & Mensa Rempartstraße',
      subtitle: 'University Library & Central Campus',
      eyeCurve: curve([
        pt(-640, 110, 290),
        pt(-510, 108, 360),
        pt(-340, 115, 395),
      ]),
      targetCurve: curve([
        pt(-540, 22, 180),
        pt(-480, 18, 245),
        pt(-428, 14, 352),
      ]),
    },
    {
      startSec: 8.0,
      endSec: 12.2,
      night: true,
      baechle: true,
      tag: 'NIGHT · OVERVIEW',
      title: 'Freiburg im Breisgau',
      subtitle: 'Full City Basin & Black Forest Night Lights',
      eyeCurve: curve([
        pt(-2250, 920, 2050),
        pt(-1450, 760, 2350),
        pt(-400, 680, 2420),
      ]),
      targetCurve: curve([
        pt(0, 40, 0),
        pt(-60, 40, -60),
        pt(40, 40, 40),
      ]),
    },
    {
      startSec: 12.2,
      endSec: 14.3,
      night: true,
      baechle: true,
      tag: 'NIGHT · GATEWAY',
      title: 'Martinstor & Glowing Bächle',
      subtitle: 'Illuminated Medieval Gate & Water Channels',
      eyeCurve: curve([
        pt(-365, 86, 110),
        pt(-270, 78, 145),
        pt(-140, 82, 175),
      ]),
      targetCurve: curve([
        pt(-242.7, 26, 242.8),
        pt(-210, 20, 220),
        pt(-105, 10, 175),
      ]),
    },
    {
      startSec: 14.3,
      endSec: 16.4,
      night: true,
      baechle: false,
      tag: 'NIGHT · NORTHWEST',
      title: 'Flugplatz & Technische Fakultät',
      subtitle: 'Airfield Aircraft & Engineering Campus',
      eyeCurve: curve([
        pt(-1140, 130, -2900),
        pt(-1260, 135, -2420),
        pt(-1460, 145, -1720),
      ]),
      targetCurve: curve([
        pt(-1325, 10, -2740),
        pt(-1310, 14, -2300),
        pt(-1280, 18, -1862),
      ]),
    },
    {
      startSec: 16.4,
      endSec: 18.5,
      night: true,
      baechle: false,
      tag: 'NIGHT · DORMS',
      title: 'StuSie & Vauban',
      subtitle: 'Seepark Student Village & Eco-District',
      eyeCurve: curve([
        pt(-2720, 150, -1180),
        pt(-2460, 180, -320),
        pt(-2150, 150, 2450),
      ]),
      targetCurve: curve([
        pt(-2476, 16, -1359),
        pt(-2240, 16, 420),
        pt(-1911, 14, 2223),
      ]),
    },
  ];

  let active = false;
  let recording = false;
  let offlineExporting = false;
  let cancelExport = false;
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

  const updatePill = (customText?: string): void => {
    if (!pill || !pillText) return;
    if (!active) {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    pill.classList.toggle('is-recording', recording);
    if (customText) {
      pillText.textContent = customText;
      return;
    }
    const sec = Math.min(DURATION_SEC, elapsedSec).toFixed(1);
    pillText.textContent = recording
      ? `Recording 60 FPS MP4 · ${sec}s / ${DURATION_SEC}s`
      : `60 FPS Showcase · ${sec}s / ${DURATION_SEC}s`;
  };

  const updateDomCaption = (shot: Shot | null): void => {
    if (!capEl || !capTag || !capTitle || !capSub) return;
    if (!shot || offlineExporting) {
      capEl.hidden = true;
      return;
    }
    capEl.hidden = false;
    capTag.textContent = shot.tag;
    capTitle.textContent = shot.title;
    capSub.textContent = shot.subtitle;
  };

  const applyShotPose = (tSec: number): Shot => {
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
      // Instant mode switch on Shot 0 and the dramatic 8s Day->Night cut
      setMode(shot.night ? 'night' : 'day', true);
      setBaechle(shot.baechle);
      updateDomCaption(shot);
    }

    const span = Math.max(0.001, shot.endSec - shot.startSec);
    const localT = smoothBlend((tSec - shot.startSec) / span);
    shot.eyeCurve.getPoint(localT, tmpEye);
    shot.targetCurve.getPoint(localT, tmpTarget);

    const safeEyeY = Math.max(tmpEye.y, heightAt(tmpEye.x, tmpEye.z) + 18);
    camera.position.set(tmpEye.x, safeEyeY, tmpEye.z);
    camera.lookAt(tmpTarget);
    return shot;
  };

  const cleanupFallbackRecorder = (): void => {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
    recorder = null;
  };

  const beginFallbackRecording = (): void => {
    const captureFn = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream;
    if (typeof captureFn !== 'function' || typeof MediaRecorder === 'undefined') {
      recording = false;
      return;
    }
    try {
      const stream = captureFn.call(canvas, FPS);
      const mimeType = pickSupportedWebmMime();
      const recOptions: MediaRecorderOptions = { videoBitsPerSecond: 16_000_000 };
      if (mimeType) recOptions.mimeType = mimeType;

      const mr = new MediaRecorder(stream, recOptions);
      recordedChunks = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
      };
      mr.onstop = () => {
        if (recordedChunks.length > 0) {
          const blob = new Blob(recordedChunks, { type: mimeType || 'video/webm' });
          triggerDownload(blob, WEBM_FILENAME);
        }
        recordedChunks = [];
        cleanupFallbackRecorder();
      };
      mr.start(250);
      mediaStream = stream;
      recorder = mr;
      recording = true;
    } catch {
      recording = false;
      cleanupFallbackRecorder();
    }
  };

  const runOfflineMp4Export = async (): Promise<void> => {
    const targetW = window.innerWidth >= 1600 ? 1920 : 1280;
    const targetH = targetW === 1920 ? 1080 : 720;
    const config = await pickH264Config(targetW, targetH);
    if (!config) {
      beginFallbackRecording();
      return;
    }

    offlineExporting = true;
    cancelExport = false;
    recording = true;
    updateDomCaption(null);

    const prevW = window.innerWidth;
    const prevH = window.innerHeight;
    const prevDpr = getBasePixelRatio();

    // Offscreen 2D compositor canvas so lower-third place captions are burned into the MP4
    const compCanvas = document.createElement('canvas');
    compCanvas.width = targetW;
    compCanvas.height = targetH;
    const compCtx = compCanvas.getContext('2d');

    let encoder: VideoEncoder | null = null;
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(targetW, targetH, false);
      camera.aspect = targetW / targetH;
      camera.updateProjectionMatrix();

      const muxerTarget = new ArrayBufferTarget();
      const muxer = new Muxer({
        target: muxerTarget,
        video: { codec: 'avc', width: targetW, height: targetH },
        fastStart: 'in-memory',
      });

      let encodeError: unknown = null;
      encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encodeError = err;
        },
      });
      encoder.configure(config);

      for (let f = 0; f < TOTAL_FRAMES; f++) {
        if (cancelExport || encodeError) break;

        elapsedSec = f / FPS;
        const shot = applyShotPose(elapsedSec);
        renderStep(1 / FPS, tmpTarget);

        let frameSource: CanvasImageSource = canvas;
        if (compCtx) {
          compCtx.drawImage(canvas, 0, 0, targetW, targetH);
          drawLowerThirdCaption(compCtx, targetW, targetH, shot, elapsedSec);
          frameSource = compCanvas;
        }

        const vf = new VideoFrame(frameSource, {
          timestamp: Math.round((f * 1_000_000) / FPS),
          duration: Math.round(1_000_000 / FPS),
        });
        encoder.encode(vf, { keyFrame: f % FPS === 0 });
        vf.close();

        if (f % 15 === 0) {
          const pct = Math.round(((f + 1) / TOTAL_FRAMES) * 100);
          updatePill(`Rendering 60 FPS MP4 · ${pct}% (${shot.title})`);
        }

        if (f % 3 === 0 || encoder.encodeQueueSize > 6) {
          while (encoder.encodeQueueSize > 8 && !cancelExport && !encodeError) {
            await new Promise<void>((r) => setTimeout(r, 4));
          }
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }

      if (!cancelExport && !encodeError) {
        updatePill('Finalizing MP4 video…');
        await encoder.flush();
        muxer.finalize();
        const blob = new Blob([muxerTarget.buffer], { type: 'video/mp4' });
        triggerDownload(blob, MP4_FILENAME);
      }
    } catch (err) {
      console.warn('60 FPS MP4 export failed:', err);
    } finally {
      if (encoder && encoder.state !== 'closed') {
        try {
          encoder.close();
        } catch {
          // ignore
        }
      }
      renderer.setPixelRatio(prevDpr);
      renderer.setSize(prevW, prevH, true);
      camera.aspect = prevW / Math.max(1, prevH);
      camera.updateProjectionMatrix();

      offlineExporting = false;
      recording = false;
      stop();
    }
  };

  const stop = (): void => {
    if (!active) return;
    if (offlineExporting) {
      cancelExport = true;
      return;
    }

    active = false;
    looping = false;
    lastShotIndex = -1;

    document.body.classList.remove('is-cinema');
    updateDomCaption(null);
    updatePill();

    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupFallbackRecorder();
    }
    recording = false;

    cameraCtrl.jumpTo(
      [camera.position.x, camera.position.y, camera.position.z],
      [tmpTarget.x, tmpTarget.y, tmpTarget.z],
    );
    setMode(prevMode, false);
    setBaechle(prevBaechle);
    onStop?.();
  };

  const start = (opts: ShowcaseStartOptions = {}): void => {
    if (active) stop();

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
      updatePill('Preparing 60 FPS MP4…');
      void runOfflineMp4Export();
    } else {
      recording = false;
      updatePill();
    }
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
      if (offlineExporting) return true;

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
      if (Math.floor(elapsedSec * 4) !== Math.floor((elapsedSec - dt) * 4)) {
        updatePill();
      }
      return true;
    },
    dispose() {
      cancelExport = true;
      stop();
      window.removeEventListener('keydown', onKeyDown);
      stopBtn?.removeEventListener('click', onStopClick);
    },
  };
}
