import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityData, CityLine, TerrainSampler } from '../types/city';

interface GraphEdge {
  from: number;
  to: number;
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  dx: number;
  dz: number;
  len: number;
  width: number;
  isBridge: boolean;
}

interface GraphNode {
  x: number;
  z: number;
  out: number[];
}

interface RoutingGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

interface HeadsignSpec {
  lineNum: string;
  dest: string;
  badgeColor: string;
}

const TRAM_SEG_COUNT = 4;
const TRAM_SEG_SPACING = 7.2;

const HEADSIGNS: readonly HeadsignSpec[] = [
  { lineNum: '1', dest: 'Littenweiler', badgeColor: '#d32f2f' },
  { lineNum: '1', dest: 'Landwasser', badgeColor: '#d32f2f' },
  { lineNum: '1', dest: 'Hauptbahnhof', badgeColor: '#d32f2f' },
  { lineNum: '2', dest: 'Günterstal', badgeColor: '#2e7d32' },
  { lineNum: '2', dest: 'Zähringen', badgeColor: '#2e7d32' },
  { lineNum: '3', dest: 'Vauban', badgeColor: '#ef6c00' },
  { lineNum: '4', dest: 'Messe · Tech.Fak', badgeColor: '#1565c0' },
  { lineNum: '5', dest: 'Rieselfeld', badgeColor: '#6a1b9a' },
] as const;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

// Wiwilíbrücke world reference (matches landmarks.ts)
const WIWILI_X = -753.8;
const WIWILI_Z = -49.0;
const WIWILI_ROT = -0.342;
const WIWILI_COS = Math.cos(WIWILI_ROT);
const WIWILI_SIN = Math.sin(WIWILI_ROT);

export interface TrafficController {
  setNight(night: number): void;
  setVisible(visible: boolean): void;
}

function sampleGroundOrBridge(
  x: number,
  z: number,
  isBridge: boolean,
  yStart: number,
  yEnd: number,
  tPoly: number,
  heightAt: TerrainSampler,
): number {
  const terrainY = heightAt(x, z);
  if (!isBridge) return terrainY;

  const dx = x - WIWILI_X;
  const dz = z - WIWILI_Z;
  const lx = dx * WIWILI_COS - dz * WIWILI_SIN;
  const lz = dx * WIWILI_SIN + dz * WIWILI_COS;
  if (Math.abs(lz) < 16 && Math.abs(lx) < 72) {
    const centerGround = heightAt(WIWILI_X, WIWILI_Z);
    const deckH = centerGround + 7.45;
    if (Math.abs(lx) <= 46) {
      return Math.max(terrainY + 0.2, deckH);
    }
    const rampT = 1 - (Math.abs(lx) - 46) / 26;
    return Math.max(terrainY + 0.12, THREE.MathUtils.lerp(terrainY, deckH, rampT));
  }

  const interpY = yStart + (yEnd - yStart) * tPoly;
  return Math.max(terrainY + 0.15, interpY);
}

function buildGraph(
  lines: CityLine[],
  heightAt: TerrainSampler,
  opts: {
    match: (line: CityLine) => boolean;
    snapDist: number;
    respectOneway: boolean;
    maxSlope?: number;
  },
): RoutingGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const cellMap = new Map<string, number>();
  const invSnap = 1 / opts.snapDist;

  const getOrCreateNode = (x: number, z: number): number => {
    const gx = Math.round(x * invSnap);
    const gz = Math.round(z * invSnap);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const key = `${gx + ox},${gz + oz}`;
        const existing = cellMap.get(key);
        if (existing !== undefined) {
          const n = nodes[existing];
          if (Math.hypot(n.x - x, n.z - z) <= opts.snapDist) {
            return existing;
          }
        }
      }
    }
    const id = nodes.length;
    nodes.push({ x, z, out: [] });
    cellMap.set(`${gx},${gz}`, id);
    return id;
  };

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (!opts.match(line) || line.p.length < 2) continue;
    const pts = line.p;
    const isBridge = line.b === 1;
    const yStart = heightAt(pts[0][0], pts[0][1]);
    const yEnd = heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const segCount = pts.length - 1;

    for (let i = 0; i < segCount; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const segDx = p1[0] - p0[0];
      const segDz = p1[1] - p0[1];
      const len = Math.hypot(segDx, segDz);
      if (len < 0.6) continue;

      const ay = sampleGroundOrBridge(p0[0], p0[1], isBridge, yStart, yEnd, i / segCount, heightAt);
      const by = sampleGroundOrBridge(
        p1[0],
        p1[1],
        isBridge,
        yStart,
        yEnd,
        (i + 1) / segCount,
        heightAt,
      );
      if (opts.maxSlope !== undefined && Math.abs(by - ay) / len > opts.maxSlope) {
        continue;
      }

      const from = getOrCreateNode(p0[0], p0[1]);
      const to = getOrCreateNode(p1[0], p1[1]);
      if (from === to) continue;

      const dx = segDx / len;
      const dz = segDz / len;
      const fwdIdx = edges.length;

      edges.push({
        from,
        to,
        ax: p0[0],
        az: p0[1],
        ay,
        bx: p1[0],
        bz: p1[1],
        by,
        dx,
        dz,
        len,
        width: line.w,
        isBridge,
      });
      nodes[from].out.push(fwdIdx);

      const allowReverse = !opts.respectOneway || line.o !== 1;
      if (allowReverse) {
        const revIdx = edges.length;
        edges.push({
          from: to,
          to: from,
          ax: p1[0],
          az: p1[1],
          ay: by,
          bx: p0[0],
          bz: p0[1],
          by: ay,
          dx: -dx,
          dz: -dz,
          len,
          width: line.w,
          isBridge,
        });
        nodes[to].out.push(revIdx);
      }
    }
  }

  return { nodes, edges };
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8, 10, 14, 0.85)');
  grad.addColorStop(0.55, 'rgba(8, 10, 14, 0.42)');
  grad.addColorStop(1, 'rgba(8, 10, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createHeadsignAtlas(): THREE.CanvasTexture {
  const rowW = 512;
  const rowH = 128;
  const c = document.createElement('canvas');
  c.width = rowW;
  c.height = rowH * HEADSIGNS.length;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, c.width, c.height);

  for (let i = 0; i < HEADSIGNS.length; i++) {
    const spec = HEADSIGNS[i];
    const y0 = i * rowH;

    // LED panel housing background & bezel
    ctx.fillStyle = '#141922';
    ctx.fillRect(6, y0 + 6, rowW - 12, rowH - 12);
    ctx.strokeStyle = '#333b48';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, y0 + 8, rowW - 16, rowH - 16);

    // VAG line badge pill on left
    ctx.fillStyle = spec.badgeColor;
    ctx.beginPath();
    ctx.roundRect(18, y0 + 18, 86, rowH - 36, 14);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 58px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.lineNum, 61, y0 + rowH * 0.52);

    // Glowing amber VAG matrix text on right
    ctx.fillStyle = '#ffd56a';
    ctx.font = '700 44px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.dest, 122, y0 + rowH * 0.52, rowW - 144);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function normalizeGeom(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index !== null ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (g.hasAttribute('uv')) g.deleteAttribute('uv');
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  return g;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  merged.computeVertexNormals();
  return merged;
}

function makeTramUpperGeom(): THREE.BufferGeometry {
  const upper = new THREE.BoxGeometry(2.36, 1.38, 6.55);
  upper.translate(0, 2.34, 0);
  const roof = new THREE.BoxGeometry(2.24, 0.16, 6.35);
  roof.translate(0, 3.08, 0);
  const hvac = new THREE.BoxGeometry(1.52, 0.34, 1.9);
  hvac.translate(0, 3.3, 0);
  const panto = new THREE.BoxGeometry(0.9, 0.12, 0.9);
  panto.translate(0, 3.22, -1.8);
  return mergeParts([
    normalizeGeom(upper),
    normalizeGeom(roof),
    normalizeGeom(hvac),
    normalizeGeom(panto),
  ]);
}

function makeTramLowerGeom(): THREE.BufferGeometry {
  const skirt = new THREE.BoxGeometry(2.38, 1.18, 6.62);
  skirt.translate(0, 1.06, 0);
  const chassis = new THREE.BoxGeometry(1.88, 0.42, 6.2);
  chassis.translate(0, 0.36, 0);
  const bellows = new THREE.BoxGeometry(1.9, 2.35, 0.72);
  bellows.translate(0, 1.72, -3.52);
  return mergeParts([normalizeGeom(skirt), normalizeGeom(chassis), normalizeGeom(bellows)]);
}

function makeTramWindowsGeom(): THREE.BufferGeometry {
  const sideL = new THREE.BoxGeometry(0.08, 1.02, 5.75);
  sideL.translate(-1.17, 2.26, 0);
  const sideR = new THREE.BoxGeometry(0.08, 1.02, 5.75);
  sideR.translate(1.17, 2.26, 0);
  const windshield = new THREE.BoxGeometry(1.92, 0.88, 0.1);
  windshield.translate(0, 2.16, 3.27);
  return mergeParts([normalizeGeom(sideL), normalizeGeom(sideR), normalizeGeom(windshield)]);
}

function makeDualLightGeom(zPos: number, yPos: number, spread: number, r: number): THREE.BufferGeometry {
  const left = new THREE.BoxGeometry(r * 2, r * 1.4, 0.12);
  left.translate(-spread, yPos, zPos);
  const right = new THREE.BoxGeometry(r * 2, r * 1.4, 0.12);
  right.translate(spread, yPos, zPos);
  return mergeParts([normalizeGeom(left), normalizeGeom(right)]);
}

function makeCarBodyGeom(): THREE.BufferGeometry {
  const chassis = new THREE.BoxGeometry(1.82, 0.64, 4.18);
  chassis.translate(0, 0.56, 0);
  const hood = new THREE.BoxGeometry(1.74, 0.2, 1.25);
  hood.translate(0, 0.9, 1.32);
  const wheels = [
    [-0.86, 0.28, 1.28],
    [0.86, 0.28, 1.28],
    [-0.86, 0.28, -1.28],
    [0.86, 0.28, -1.28],
  ];
  const parts = [normalizeGeom(chassis), normalizeGeom(hood)];
  for (let i = 0; i < wheels.length; i++) {
    const w = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 8);
    w.rotateZ(Math.PI * 0.5);
    w.translate(wheels[i][0], wheels[i][1], wheels[i][2]);
    parts.push(normalizeGeom(w));
  }
  return mergeParts(parts);
}

function makeBikeFrameGeom(): THREE.BufferGeometry {
  const frontWheel = new THREE.TorusGeometry(0.32, 0.045, 5, 10);
  frontWheel.rotateY(Math.PI * 0.5);
  frontWheel.translate(0, 0.34, 0.54);
  const rearWheel = new THREE.TorusGeometry(0.32, 0.045, 5, 10);
  rearWheel.rotateY(Math.PI * 0.5);
  rearWheel.translate(0, 0.34, -0.54);
  const frameBar = new THREE.BoxGeometry(0.06, 0.08, 1.05);
  frameBar.translate(0, 0.68, 0);
  const fork = new THREE.BoxGeometry(0.06, 0.66, 0.06);
  fork.rotateX(-0.24);
  fork.translate(0, 0.66, 0.44);
  const handle = new THREE.BoxGeometry(0.46, 0.05, 0.05);
  handle.translate(0, 0.98, 0.36);
  return mergeParts([
    normalizeGeom(frontWheel),
    normalizeGeom(rearWheel),
    normalizeGeom(frameBar),
    normalizeGeom(fork),
    normalizeGeom(handle),
  ]);
}

function makeCyclistBodyGeom(): THREE.BufferGeometry {
  const torso = new THREE.BoxGeometry(0.36, 0.56, 0.24);
  torso.rotateX(0.32);
  torso.translate(0, 1.18, 0.04);
  const legs = new THREE.BoxGeometry(0.28, 0.54, 0.2);
  legs.translate(0, 0.72, -0.1);
  return mergeParts([normalizeGeom(torso), normalizeGeom(legs)]);
}

function setupInstanced(
  parent: THREE.Group,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  count: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geom, mat, count);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function pickHeadsignIndex(x: number, z: number, fx: number, fz: number): number {
  const toHbfX = -744 - x;
  const toHbfZ = -232 - z;
  const headingToHbf = toHbfX * fx + toHbfZ * fz;

  // Center & Stühlingerbrucke approaching Hauptbahnhof
  if (Math.hypot(x + 620, z + 150) < 340 && headingToHbf > 45 && fz < -0.15) {
    return 2; // 1 Hauptbahnhof
  }

  // East Dreisam / Littenweiler corridor
  if (x > 260 && z > -200 && z < 2000) {
    return fx >= -0.1 ? 0 : 1; // 1 Littenweiler <-> 1 Landwasser
  }

  // Technical Faculty / Messe branch
  if (z < -950 && x < -450 && x > -2100) {
    return fz <= 0.1 ? 6 : 4; // 4 Messe · Tech.Fak <-> 2 Zähringen
  }

  // Northwest Mooswald / Landwasser / StuSie branch
  if (x <= -1850 && z < 150) {
    return fx <= 0.1 ? 1 : 0; // 1 Landwasser <-> 1 Littenweiler
  }

  // North Zähringen corridor
  if (z < -550 && x >= -450) {
    return fz <= 0 ? 4 : 3; // 2 Zähringen <-> 2 Günterstal
  }

  // Southwest Vauban corridor
  if (z > 650 && x < -420) {
    return fz >= -0.1 || fx < -0.3 ? 5 : 2; // 3 Vauban <-> 1 Hauptbahnhof
  }

  // South Günterstal corridor
  if (z > 650 && x >= -420) {
    return fz >= 0 ? 3 : 4; // 2 Günterstal <-> 2 Zähringen
  }

  // West Haslach / Rieselfeld corridor
  if (x < -900 && z >= -200 && z <= 650) {
    return fx <= 0 ? 7 : 2; // 5 Rieselfeld <-> 1 Hauptbahnhof
  }

  // Central Altstadt hubs: choose by heading azimuth
  if (Math.abs(fx) >= Math.abs(fz)) {
    return fx >= 0 ? 0 : 7; // Eastbound -> 1 Littenweiler, Westbound -> 5 Rieselfeld
  }
  return fz >= 0 ? 5 : 6; // Southbound -> 3 Vauban, Northbound -> 4 Messe · Tech.Fak
}

interface PolySample {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  pitch: number;
}

function buildPolylineSamples(line: CityLine, heightAt: TerrainSampler): {
  cumLen: Float32Array;
  pts: [number, number][];
  yPts: Float32Array;
  totalLen: number;
} {
  const pts = line.p;
  const n = pts.length;
  const cumLen = new Float32Array(n);
  const yPts = new Float32Array(n);
  const isBridge = line.b === 1;
  const yStart = heightAt(pts[0][0], pts[0][1]);
  const yEnd = heightAt(pts[n - 1][0], pts[n - 1][1]);
  yPts[0] = sampleGroundOrBridge(pts[0][0], pts[0][1], isBridge, yStart, yEnd, 0, heightAt);

  for (let i = 1; i < n; i++) {
    const segLen = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cumLen[i] = cumLen[i - 1] + segLen;
    yPts[i] = sampleGroundOrBridge(
      pts[i][0],
      pts[i][1],
      isBridge,
      yStart,
      yEnd,
      i / (n - 1),
      heightAt,
    );
  }
  return { cumLen, pts, yPts, totalLen: cumLen[n - 1] };
}

function sampleAlongPoly(
  cumLen: Float32Array,
  pts: [number, number][],
  yPts: Float32Array,
  dist: number,
  forward: boolean,
): PolySample {
  const maxD = cumLen[cumLen.length - 1];
  const d = Math.max(0, Math.min(maxD, dist));
  let idx = 0;
  while (idx < cumLen.length - 2 && cumLen[idx + 1] < d) idx++;
  const segLen = Math.max(1e-4, cumLen[idx + 1] - cumLen[idx]);
  const t = (d - cumLen[idx]) / segLen;
  const p0 = pts[idx];
  const p1 = pts[idx + 1];
  const x = p0[0] + (p1[0] - p0[0]) * t;
  const z = p0[1] + (p1[1] - p0[1]) * t;
  const y = yPts[idx] + (yPts[idx + 1] - yPts[idx]) * t;
  const dir = forward ? 1 : -1;
  const dx = ((p1[0] - p0[0]) / segLen) * dir;
  const dz = ((p1[1] - p0[1]) / segLen) * dir;
  const pitch = -Math.atan2((yPts[idx + 1] - yPts[idx]) * dir, segLen);
  return { x, y, z, dx, dz, pitch };
}

/**
 * Populates static VAG Freiburg articulated trams (with readable front LED route
 * headsigns), parked/lined cars, cyclists, and plaza pedestrians with zero
 * per-frame CPU simulation overhead.
 */
export function createTraffic(
  scene: THREE.Scene,
  city: CityData,
  heightAt: TerrainSampler,
  lite: boolean,
): TrafficController {
  const root = new THREE.Group();
  root.name = 'freiburg-traffic';
  scene.add(root);

  const rand = createMulberry32(20260417);
  const shadowTex = createShadowTexture();
  const shadowGeom = new THREE.PlaneGeometry(1, 1);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.42,
  });

  const tramWinMat = new THREE.MeshStandardMaterial({
    color: '#202830',
    roughness: 0.22,
    metalness: 0.65,
    emissive: '#ffd98a',
    emissiveIntensity: 0,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#f5efd8',
    roughness: 0.25,
    emissive: '#ffe7a8',
    emissiveIntensity: 0.1,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#781414',
    roughness: 0.35,
    emissive: '#ff281e',
    emissiveIntensity: 0.1,
  });
  const bikeLightMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.2,
    emissive: '#fff4d4',
    emissiveIntensity: 0.15,
  });
  const headsignAtlas = createHeadsignAtlas();
  const headsignMat = new THREE.MeshStandardMaterial({
    map: headsignAtlas,
    emissiveMap: headsignAtlas,
    emissive: '#ffffff',
    emissiveIntensity: 0.62,
    roughness: 0.28,
    metalness: 0.05,
  });

  // =========================================================================
  // 1. STATIC VAG FREIBURG TRAMS ACROSS EVERY ROUTE + FRONT LED HEADSIGNS
  // =========================================================================
  interface PlacedTram {
    segments: PolySample[];
    headsignIdx: number;
  }

  // 1a. Stitch connected tramGraph paths at iconic city hubs so short downtown
  // OSM segments (Bertoldsbrunnen, Hauptbahnhof, University, Stühlingerbrücke)
  // always showcase articulated trams with crisp front LED headsigns.
  const tramGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'tram',
    snapDist: 1.8,
    respectOneway: true,
  });

  const placedTrams: PlacedTram[] = [];
  const maxTrams = lite ? 55 : 110;
  const minTramGapSq = 50 * 50;
  const trainLen = (TRAM_SEG_COUNT - 1) * TRAM_SEG_SPACING;

  const isClearForTram = (x: number, z: number): boolean => {
    for (let j = 0; j < placedTrams.length; j++) {
      const other = placedTrams[j].segments[0];
      const rx = x - other.x;
      const rz = z - other.z;
      if (rx * rx + rz * rz < minTramGapSq) return false;
    }
    return true;
  };

  const TRAM_HUBS: readonly [number, number][] = [
    [-195, 130],   // Bertoldsbrunnen / Kaiser-Joseph-Straße
    [-215, 215],   // Martinstor / Bertoldstraße south
    [-675, -195],  // Hauptbahnhof Stühlingerbrücke overpass
    [-555, -80],   // Hauptbahnhof East approach / Stadttheater
    [-435, 95],    // Bertoldstraße / University
    [-1280, -1720],// Technical Faculty / Messe
    [-2380, -1350],// StuSie / Sundgauallee
    [-1950, 2180], // Vauban Allee
    [1610, 977],   // Oberau / MusiKantine
    [2950, 1480],  // Littenweiler
  ];

  for (let hi = 0; hi < TRAM_HUBS.length && placedTrams.length < maxTrams; hi++) {
    const [hx, hz] = TRAM_HUBS[hi];
    let bestEdge = -1;
    let bestD2 = 180 * 180;
    for (let ei = 0; ei < tramGraph.edges.length; ei++) {
      const e = tramGraph.edges[ei];
      const mx = e.ax + e.dx * e.len * 0.5;
      const mz = e.az + e.dz * e.len * 0.5;
      const d2 = (mx - hx) * (mx - hx) + (mz - hz) * (mz - hz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestEdge = ei;
      }
    }
    if (bestEdge < 0) continue;

    // Walk smoothly downstream along connected tramGraph edges (~34 m total)
    const first = tramGraph.edges[bestEdge];
    const pts: [number, number][] = [[first.ax, first.az], [first.bx, first.bz]];
    const yPtsArr: number[] = [first.ay, first.by];
    const cumArr: number[] = [0, first.len];
    let totalLen = first.len;
    let curIdx = bestEdge;
    let steps = 0;
    while (totalLen < trainLen + 10 && steps < 12) {
      steps++;
      const cur = tramGraph.edges[curIdx];
      const outs = tramGraph.nodes[cur.to].out;
      let nextIdx = -1;
      let bestDot = 0.5;
      for (let oi = 0; oi < outs.length; oi++) {
        const candIdx = outs[oi];
        const cand = tramGraph.edges[candIdx];
        const dot = cur.dx * cand.dx + cur.dz * cand.dz;
        if (dot > bestDot) {
          bestDot = dot;
          nextIdx = candIdx;
        }
      }
      if (nextIdx < 0) break;
      const nxt = tramGraph.edges[nextIdx];
      totalLen += nxt.len;
      pts.push([nxt.bx, nxt.bz]);
      yPtsArr.push(nxt.by);
      cumArr.push(totalLen);
      curIdx = nextIdx;
    }
    if (totalLen < trainLen + 3) continue;

    const cumLen = Float32Array.from(cumArr);
    const yPts = Float32Array.from(yPtsArr);
    const dLead = totalLen - 1.2;
    const lead = sampleAlongPoly(cumLen, pts, yPts, dLead, true);
    if (!isClearForTram(lead.x, lead.z)) continue;

    const segments: PolySample[] = [];
    let valid = true;
    for (let s = 0; s < TRAM_SEG_COUNT; s++) {
      const segD = dLead - s * TRAM_SEG_SPACING;
      if (segD < 0.5) {
        valid = false;
        break;
      }
      segments.push(sampleAlongPoly(cumLen, pts, yPts, segD, true));
    }
    if (!valid) continue;

    placedTrams.push({
      segments,
      headsignIdx: pickHeadsignIndex(lead.x, lead.z, lead.dx, lead.dz),
    });
  }

  // 1b. Multi-pass round-robin across every long tram corridor
  const tramLines = city.lines
    .filter((l) => l.k === 'tram' && l.p.length >= 2)
    .map((line) => ({ line, poly: buildPolylineSamples(line, heightAt) }))
    .filter((item) => item.poly.totalLen >= 45)
    .sort((a, b) => b.poly.totalLen - a.poly.totalLen);

  const tramInterval = lite ? 240 : 185;
  const maxPasses = 9;

  for (let pass = 0; pass < maxPasses && placedTrams.length < maxTrams; pass++) {
    for (let li = 0; li < tramLines.length && placedTrams.length < maxTrams; li++) {
      const { line, poly } = tramLines[li];
      const startPad = trainLen + 26;
      if (poly.totalLen < startPad + 16) continue;

      const offsetDist = startPad + ((li % 3) * 68) + pass * tramInterval;
      if (offsetDist > poly.totalLen - 12) continue;

      const forward = line.o === 1 ? true : ((pass + li) & 1) === 0;
      const dLead = forward ? offsetDist : poly.totalLen - offsetDist;
      const lead = sampleAlongPoly(poly.cumLen, poly.pts, poly.yPts, dLead, forward);
      if (!isClearForTram(lead.x, lead.z)) continue;

      const segments: PolySample[] = [];
      let valid = true;
      for (let s = 0; s < TRAM_SEG_COUNT; s++) {
        const backDist = s * TRAM_SEG_SPACING;
        const segD = forward ? dLead - backDist : dLead + backDist;
        if (segD < 2 || segD > poly.totalLen - 2) {
          valid = false;
          break;
        }
        segments.push(sampleAlongPoly(poly.cumLen, poly.pts, poly.yPts, segD, forward));
      }
      if (!valid) continue;

      placedTrams.push({
        segments,
        headsignIdx: pickHeadsignIndex(lead.x, lead.z, lead.dx, lead.dz),
      });
    }
  }

  if (placedTrams.length > 0) {
    const tramCount = placedTrams.length;
    const tramSegTotal = tramCount * TRAM_SEG_COUNT;
    const tramLowerMesh = setupInstanced(
      root,
      makeTramLowerGeom(),
      new THREE.MeshStandardMaterial({ color: '#c8232c', roughness: 0.45, metalness: 0.12 }),
      tramSegTotal,
    );
    const tramUpperMesh = setupInstanced(
      root,
      makeTramUpperGeom(),
      new THREE.MeshStandardMaterial({ color: '#f4f3ee', roughness: 0.42, metalness: 0.08 }),
      tramSegTotal,
    );
    const tramWinMesh = setupInstanced(root, makeTramWindowsGeom(), tramWinMat, tramSegTotal);
    const tramHeadMesh = setupInstanced(
      root,
      makeDualLightGeom(3.32, 0.85, 0.78, 0.15),
      headlightMat,
      tramCount,
    );
    const tramTailMesh = setupInstanced(
      root,
      makeDualLightGeom(-3.32, 0.85, 0.78, 0.14),
      taillightMat,
      tramCount,
    );
    const tramShadowMesh = setupInstanced(root, shadowGeom, shadowMat, tramSegTotal);

    const signBoxGeom = new THREE.BoxGeometry(2.36, 0.62, 0.16);
    signBoxGeom.translate(0, 2.94, 3.25);
    const tramSignBoxMesh = setupInstanced(
      root,
      signBoxGeom,
      new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.55, metalness: 0.2 }),
      tramCount,
    );

    const headsignParts: THREE.BufferGeometry[] = [];
    const nSigns = HEADSIGNS.length;

    for (let i = 0; i < tramCount; i++) {
      const tram = placedTrams[i];
      for (let s = 0; s < TRAM_SEG_COUNT; s++) {
        const seg = tram.segments[s];
        const yaw = Math.atan2(seg.dx, seg.dz);
        const instIdx = i * TRAM_SEG_COUNT + s;

        _pos.set(seg.x, seg.y, seg.z);
        _euler.set(seg.pitch, yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);

        tramLowerMesh.setMatrixAt(instIdx, _mat4);
        tramUpperMesh.setMatrixAt(instIdx, _mat4);
        tramWinMesh.setMatrixAt(instIdx, _mat4);

        if (s === 0) {
          tramHeadMesh.setMatrixAt(i, _mat4);
          tramSignBoxMesh.setMatrixAt(i, _mat4);

          // Bake world-positioned glowing LED front destination board into single batched mesh
          const quad = new THREE.PlaneGeometry(2.26, 0.56);
          quad.translate(0, 2.94, 3.345);
          quad.applyMatrix4(_mat4);
          const uv = quad.attributes.uv;
          const vTop = 1 - tram.headsignIdx / nSigns - 0.003;
          const vBot = 1 - (tram.headsignIdx + 1) / nSigns + 0.003;
          for (let vi = 0; vi < uv.count; vi++) {
            const rawV = uv.getY(vi);
            uv.setY(vi, THREE.MathUtils.lerp(vBot, vTop, rawV));
          }
          headsignParts.push(quad.index ? quad.toNonIndexed() : quad);
          if (quad.index) quad.dispose();
        }
        if (s === TRAM_SEG_COUNT - 1) {
          tramTailMesh.setMatrixAt(i, _mat4);
        }

        _pos.set(seg.x, seg.y + 0.08, seg.z);
        _euler.set(0, yaw, 0);
        _quat.setFromEuler(_euler);
        _scale.set(2.9, 1, 7.1);
        _mat4.compose(_pos, _quat, _scale);
        tramShadowMesh.setMatrixAt(instIdx, _mat4);
      }
    }

    tramLowerMesh.instanceMatrix.needsUpdate = true;
    tramUpperMesh.instanceMatrix.needsUpdate = true;
    tramWinMesh.instanceMatrix.needsUpdate = true;
    tramHeadMesh.instanceMatrix.needsUpdate = true;
    tramTailMesh.instanceMatrix.needsUpdate = true;
    tramSignBoxMesh.instanceMatrix.needsUpdate = true;
    tramShadowMesh.instanceMatrix.needsUpdate = true;

    if (headsignParts.length > 0) {
      const mergedSigns = mergeGeometries(headsignParts, false);
      for (let i = 0; i < headsignParts.length; i++) headsignParts[i].dispose();
      const signMesh = new THREE.Mesh(mergedSigns, headsignMat);
      signMesh.name = 'vag-tram-headsigns';
      signMesh.frustumCulled = false;
      root.add(signMesh);
    }
  }

  // Build static routing pools for cyclists, parked cars, and pedestrians
  const cycleGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'cycle' || (l.k === 'path' && l.w >= 2.2),
    snapDist: 2.2,
    respectOneway: false,
    maxSlope: 0.16,
  });
  const roadGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'road' && l.w >= 3.5,
    snapDist: 2.2,
    respectOneway: true,
  });
  const walkGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'walk' || l.k === 'path',
    snapDist: 2.4,
    respectOneway: false,
    maxSlope: 0.24,
  });

  // =========================================================================
  // 2. STATIC FREIBURG CYCLISTS
  // =========================================================================
  const cycleCount = cycleGraph.edges.length > 0 ? (lite ? 60 : 140) : 0;
  if (cycleCount > 0) {
    const cycFrameMesh = setupInstanced(
      root,
      makeBikeFrameGeom(),
      new THREE.MeshStandardMaterial({ color: '#2b3238', roughness: 0.52, metalness: 0.55 }),
      cycleCount,
    );
    const cycJacketMesh = setupInstanced(
      root,
      makeCyclistBodyGeom(),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }),
      cycleCount,
    );
    const helmGeom = new THREE.SphereGeometry(0.15, 7, 6);
    helmGeom.translate(0, 1.56, 0.1);
    const cycHeadMesh = setupInstanced(
      root,
      helmGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
      cycleCount,
    );
    const tinyLight = new THREE.BoxGeometry(0.09, 0.08, 0.12);
    tinyLight.translate(0, 0.96, 0.44);
    const cycLightMesh = setupInstanced(root, tinyLight, bikeLightMat, cycleCount);
    const cycShadowMesh = setupInstanced(root, shadowGeom, shadowMat, cycleCount);

    const priorityEdges: number[] = [];
    for (let i = 0; i < cycleGraph.edges.length; i++) {
      const e = cycleGraph.edges[i];
      if (e.isBridge || e.width >= 2.0) priorityEdges.push(i);
    }

    const jacketPalette = ['#2c5d8a', '#c2523e', '#d49d35', '#3c7a5c', '#7a3846', '#414852', '#2f7b85', '#bf6d3b'];
    const helmetPalette = ['#e5e7eb', '#272b30', '#d4a13c', '#3c6e91', '#b8483c'];

    for (let i = 0; i < cycleCount; i++) {
      const pool = priorityEdges.length > 0 && rand() < 0.85 ? priorityEdges : null;
      const eIdx = pool
        ? pool[Math.floor(rand() * pool.length) % pool.length]
        : Math.floor(rand() * cycleGraph.edges.length) % cycleGraph.edges.length;
      const edge = cycleGraph.edges[eIdx];
      const d = rand() * edge.len;
      const t = d / edge.len;
      const off = Math.min(0.85, edge.width * 0.24) * (0.75 + rand() * 0.4);
      const x = edge.ax + edge.dx * d - edge.dz * off;
      const z = edge.az + edge.dz * d + edge.dx * off;
      const y = edge.ay + (edge.by - edge.ay) * t;
      const yaw = Math.atan2(edge.dx, edge.dz);
      const pitch = -Math.atan2(edge.by - edge.ay, edge.len);

      _pos.set(x, y, z);
      _euler.set(pitch, yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);

      cycFrameMesh.setMatrixAt(i, _mat4);
      cycJacketMesh.setMatrixAt(i, _mat4);
      cycHeadMesh.setMatrixAt(i, _mat4);
      cycLightMesh.setMatrixAt(i, _mat4);

      _color.set(jacketPalette[i % jacketPalette.length]);
      cycJacketMesh.setColorAt(i, _color);
      _color.set(helmetPalette[i % helmetPalette.length]);
      cycHeadMesh.setColorAt(i, _color);

      _pos.set(x, y + 0.06, z);
      _euler.set(0, yaw, 0);
      _quat.setFromEuler(_euler);
      _scale.set(0.75, 1, 1.55);
      _mat4.compose(_pos, _quat, _scale);
      cycShadowMesh.setMatrixAt(i, _mat4);
    }

    cycFrameMesh.instanceMatrix.needsUpdate = true;
    cycJacketMesh.instanceMatrix.needsUpdate = true;
    cycHeadMesh.instanceMatrix.needsUpdate = true;
    cycLightMesh.instanceMatrix.needsUpdate = true;
    cycShadowMesh.instanceMatrix.needsUpdate = true;
    if (cycJacketMesh.instanceColor) cycJacketMesh.instanceColor.needsUpdate = true;
    if (cycHeadMesh.instanceColor) cycHeadMesh.instanceColor.needsUpdate = true;
  }

  // =========================================================================
  // 3. STATIC CARS ON MAJOR STREETS (NON-OVERLAPPING)
  // =========================================================================
  const maxCars = roadGraph.edges.length > 0 ? (lite ? 70 : 160) : 0;
  if (maxCars > 0) {
    const wideRoadIndices: number[] = [];
    for (let i = 0; i < roadGraph.edges.length; i++) {
      if (roadGraph.edges[i].width >= 6.5) wideRoadIndices.push(i);
    }
    const carPalette = ['#d8dde2', '#3b424c', '#243347', '#edece6', '#7a2828', '#2f4d3d', '#8b8f94', '#b3583a', '#23272e'];

    interface CarPose {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      col: string;
    }
    const cars: CarPose[] = [];
    const placedPos: [number, number][] = [];
    let attempts = maxCars * 4;
    while (cars.length < maxCars && attempts-- > 0) {
      const pool = wideRoadIndices.length > 0 && rand() < 0.72 ? wideRoadIndices : null;
      const eIdx = pool
        ? pool[Math.floor(rand() * pool.length) % pool.length]
        : Math.floor(rand() * roadGraph.edges.length) % roadGraph.edges.length;
      const edge = roadGraph.edges[eIdx];
      const d = rand() * edge.len;
      const t = d / edge.len;
      const laneOff = Math.min(2.15, Math.max(1.1, edge.width * 0.24));
      const x = edge.ax + edge.dx * d - edge.dz * laneOff;
      const z = edge.az + edge.dz * d + edge.dx * laneOff;

      let ok = true;
      for (let k = Math.max(0, placedPos.length - 64); k < placedPos.length; k++) {
        const dx = placedPos[k][0] - x;
        const dz = placedPos[k][1] - z;
        if (dx * dx + dz * dz < 144) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      placedPos.push([x, z]);
      cars.push({
        x,
        y: edge.ay + (edge.by - edge.ay) * t,
        z,
        yaw: Math.atan2(edge.dx, edge.dz),
        pitch: -Math.atan2(edge.by - edge.ay, edge.len),
        col: carPalette[cars.length % carPalette.length],
      });
    }

    if (cars.length > 0) {
      const carBodyMesh = setupInstanced(
        root,
        makeCarBodyGeom(),
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.35 }),
        cars.length,
      );
      const cabinGeom = new THREE.BoxGeometry(1.58, 0.56, 2.08);
      cabinGeom.translate(0, 1.16, -0.18);
      const carCabinMesh = setupInstanced(
        root,
        cabinGeom,
        new THREE.MeshStandardMaterial({ color: '#1c242e', roughness: 0.18, metalness: 0.72 }),
        cars.length,
      );
      const carHeadMesh = setupInstanced(
        root,
        makeDualLightGeom(2.11, 0.58, 0.62, 0.12),
        headlightMat,
        cars.length,
      );
      const carTailMesh = setupInstanced(
        root,
        makeDualLightGeom(-2.11, 0.62, 0.64, 0.12),
        taillightMat,
        cars.length,
      );
      const carShadowMesh = setupInstanced(root, shadowGeom, shadowMat, cars.length);

      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        _pos.set(c.x, c.y, c.z);
        _euler.set(c.pitch, c.yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);

        carBodyMesh.setMatrixAt(i, _mat4);
        carCabinMesh.setMatrixAt(i, _mat4);
        carHeadMesh.setMatrixAt(i, _mat4);
        carTailMesh.setMatrixAt(i, _mat4);
        _color.set(c.col);
        carBodyMesh.setColorAt(i, _color);

        _pos.set(c.x, c.y + 0.06, c.z);
        _euler.set(0, c.yaw, 0);
        _quat.setFromEuler(_euler);
        _scale.set(2.1, 1, 4.55);
        _mat4.compose(_pos, _quat, _scale);
        carShadowMesh.setMatrixAt(i, _mat4);
      }
      carBodyMesh.instanceMatrix.needsUpdate = true;
      carCabinMesh.instanceMatrix.needsUpdate = true;
      carHeadMesh.instanceMatrix.needsUpdate = true;
      carTailMesh.instanceMatrix.needsUpdate = true;
      carShadowMesh.instanceMatrix.needsUpdate = true;
      if (carBodyMesh.instanceColor) carBodyMesh.instanceColor.needsUpdate = true;
    }
  }

  // =========================================================================
  // 4. STATIC PEDESTRIANS (ALTSTADT, HBF, UNI, MENSA & NEIGHBORHOOD PLAZAS)
  // =========================================================================
  const pedCount = walkGraph.edges.length > 0 ? (lite ? 320 : 780) : 0;
  if (pedCount > 0) {
    const coatGeom = new THREE.CapsuleGeometry(0.18, 0.44, 3, 6);
    coatGeom.scale(1.15, 1.0, 0.78);
    coatGeom.translate(0, 0.96, 0);
    const pedCoatMesh = setupInstanced(
      root,
      coatGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }),
      pedCount,
    );
    const headGeom = new THREE.SphereGeometry(0.135, 6, 5);
    headGeom.translate(0, 1.5, 0);
    const pedHeadMesh = setupInstanced(
      root,
      headGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
      pedCount,
    );
    const legGeom = new THREE.BoxGeometry(0.12, 0.58, 0.14);
    legGeom.translate(0, -0.29, 0);
    const legMat = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.88 });
    const pedLegLMesh = setupInstanced(root, legGeom, legMat, pedCount);
    const pedLegRMesh = setupInstanced(root, legGeom, legMat, pedCount);
    const pedShadowMesh = setupInstanced(root, shadowGeom, shadowMat, pedCount);

    const campusAndPlazaWalkEdges: number[] = [];
    for (let i = 0; i < walkGraph.edges.length; i++) {
      const e = walkGraph.edges[i];
      const inAltstadt = Math.abs(e.ax) < 820 && Math.abs(e.az) < 480;
      const nearHbfKonzerthaus = Math.hypot(e.ax + 740, e.az + 110) < 280;
      const nearMensaRempart = Math.hypot(e.ax + 428, e.az - 352) < 200;
      const nearInstitut = Math.hypot(e.ax + 240, e.az + 730) < 240;
      const nearTechFak = Math.hypot(e.ax + 1360, e.az + 1895) < 300;
      const nearStuSie = Math.hypot(e.ax + 2475, e.az + 1360) < 300;
      const nearVauban = Math.hypot(e.ax + 2050, e.az - 2220) < 300;
      const nearMensaLittenweiler = Math.hypot(e.ax - 3113, e.az - 1658) < 240;
      const nearMusiKantine = Math.hypot(e.ax - 1552, e.az - 804) < 220;
      const nearSchlossberg = Math.hypot(e.ax - 726, e.az - 96) < 260;
      if (
        inAltstadt ||
        nearHbfKonzerthaus ||
        nearMensaRempart ||
        nearInstitut ||
        nearTechFak ||
        nearStuSie ||
        nearVauban ||
        nearMensaLittenweiler ||
        nearMusiKantine ||
        nearSchlossberg
      ) {
        campusAndPlazaWalkEdges.push(i);
      }
    }

    const coatPalette = ['#2d3b4a', '#7a3832', '#4f5c48', '#8c6e4e', '#353a42', '#b0783c', '#584056', '#c7bea8', '#2e5e6e'];
    const headPalette = ['#deb899', '#cfa282', '#996e52', '#ebd0b9', '#523b2c'];

    for (let i = 0; i < pedCount; i++) {
      const useHotspot = campusAndPlazaWalkEdges.length > 0 && rand() < 0.78;
      const eIdx = useHotspot
        ? campusAndPlazaWalkEdges[Math.floor(rand() * campusAndPlazaWalkEdges.length) % campusAndPlazaWalkEdges.length]
        : Math.floor(rand() * walkGraph.edges.length) % walkGraph.edges.length;
      const edge = walkGraph.edges[eIdx];
      const d = rand() * edge.len;
      const t = d / edge.len;
      const off = (rand() - 0.5) * Math.min(2.6, Math.max(0.8, edge.width * 0.55));
      const x = edge.ax + edge.dx * d - edge.dz * off;
      const z = edge.az + edge.dz * d + edge.dx * off;
      const y = edge.ay + (edge.by - edge.ay) * t;
      const yaw = Math.atan2(edge.dx, edge.dz);
      const stride = (rand() - 0.5) * 0.36;

      _pos.set(x, y, z);
      _euler.set(0, yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);

      pedCoatMesh.setMatrixAt(i, _mat4);
      pedHeadMesh.setMatrixAt(i, _mat4);
      _color.set(coatPalette[i % coatPalette.length]);
      pedCoatMesh.setColorAt(i, _color);
      _color.set(headPalette[i % headPalette.length]);
      pedHeadMesh.setColorAt(i, _color);

      const hipX = -edge.dz * 0.095;
      const hipZ = edge.dx * 0.095;
      _pos.set(x + hipX, y + 0.58, z + hipZ);
      _euler.set(stride, yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      pedLegLMesh.setMatrixAt(i, _mat4);

      _pos.set(x - hipX, y + 0.58, z - hipZ);
      _euler.set(-stride, yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      pedLegRMesh.setMatrixAt(i, _mat4);

      _pos.set(x, y + 0.06, z);
      _euler.set(0, yaw, 0);
      _quat.setFromEuler(_euler);
      _scale.set(0.65, 1, 0.65);
      _mat4.compose(_pos, _quat, _scale);
      pedShadowMesh.setMatrixAt(i, _mat4);
    }

    pedCoatMesh.instanceMatrix.needsUpdate = true;
    pedHeadMesh.instanceMatrix.needsUpdate = true;
    pedLegLMesh.instanceMatrix.needsUpdate = true;
    pedLegRMesh.instanceMatrix.needsUpdate = true;
    pedShadowMesh.instanceMatrix.needsUpdate = true;
    if (pedCoatMesh.instanceColor) pedCoatMesh.instanceColor.needsUpdate = true;
    if (pedHeadMesh.instanceColor) pedHeadMesh.instanceColor.needsUpdate = true;
  }

  // =========================================================================
  // 5. STATIC ICE / DB TRAINS AT FREIBURG HAUPTBAHNHOF
  // =========================================================================
  const railGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'rail',
    snapDist: 2.0,
    respectOneway: false,
  });

  if (railGraph.edges.length > 0) {
    const TRAIN_CARS = 5;
    const CAR_SPACING = 15.2;
    const hbfSeedEdges: number[] = [];
    for (let i = 0; i < railGraph.edges.length; i++) {
      const e = railGraph.edges[i];
      const mx = e.ax + e.dx * e.len * 0.5;
      const mz = e.az + e.dz * e.len * 0.5;
      // Hauptbahnhof platform corridor (north-south oriented tracks)
      if (mx >= -845 && mx <= -680 && mz >= -430 && mz <= -40 && Math.abs(e.dz) > 0.72) {
        hbfSeedEdges.push(i);
      }
    }

    const placedTrains: PolySample[][] = [];
    const trainLeadPositions: [number, number][] = [];
    const minTrainTrackSepSq = 11 * 11;

    for (let si = 0; si < hbfSeedEdges.length && placedTrains.length < 6; si++) {
      const first = railGraph.edges[hbfSeedEdges[si]];
      // Avoid placing two trains on the exact same platform track
      let nearOther = false;
      for (let ti = 0; ti < trainLeadPositions.length; ti++) {
        const dx = first.ax - trainLeadPositions[ti][0];
        const dz = first.az - trainLeadPositions[ti][1];
        if (dx * dx + dz * dz < minTrainTrackSepSq * 3.5) {
          // Check lateral distance perpendicular to rail direction
          const lat = Math.abs(-dx * first.dz + dz * first.dx);
          if (lat < 9.5 && Math.hypot(dx, dz) < 110) {
            nearOther = true;
            break;
          }
        }
      }
      if (nearOther) continue;

      const pts: [number, number][] = [[first.ax, first.az], [first.bx, first.bz]];
      const yArr: number[] = [first.ay, first.by];
      const cumArr: number[] = [0, first.len];
      let totalLen = first.len;
      let curIdx = hbfSeedEdges[si];
      let steps = 0;
      const targetLen = (TRAIN_CARS - 1) * CAR_SPACING + 12;

      while (totalLen < targetLen && steps < 20) {
        steps++;
        const cur = railGraph.edges[curIdx];
        const outs = railGraph.nodes[cur.to].out;
        let nextIdx = -1;
        let bestDot = 0.75;
        for (let oi = 0; oi < outs.length; oi++) {
          const candIdx = outs[oi];
          const cand = railGraph.edges[candIdx];
          const dot = cur.dx * cand.dx + cur.dz * cand.dz;
          if (dot > bestDot) {
            bestDot = dot;
            nextIdx = candIdx;
          }
        }
        if (nextIdx < 0) break;
        const nxt = railGraph.edges[nextIdx];
        totalLen += nxt.len;
        pts.push([nxt.bx, nxt.bz]);
        yArr.push(nxt.by);
        cumArr.push(totalLen);
        curIdx = nextIdx;
      }
      if (totalLen < (TRAIN_CARS - 1) * CAR_SPACING + 4) continue;

      const cumLen = Float32Array.from(cumArr);
      const yPts = Float32Array.from(yArr);
      const cars: PolySample[] = [];
      for (let c = 0; c < TRAIN_CARS; c++) {
        cars.push(sampleAlongPoly(cumLen, pts, yPts, totalLen - 2 - c * CAR_SPACING, true));
      }
      placedTrains.push(cars);
      trainLeadPositions.push([cars[0].x, cars[0].z]);
    }

    if (placedTrains.length > 0) {
      const totalCars = placedTrains.length * TRAIN_CARS;
      const carShell = new THREE.BoxGeometry(2.9, 3.25, 14.3);
      carShell.translate(0, 2.05, 0);
      const bogie = new THREE.BoxGeometry(2.4, 0.55, 13.4);
      bogie.translate(0, 0.35, 0);
      const carGeom = mergeParts([normalizeGeom(carShell), normalizeGeom(bogie)]);

      const stripeL = new THREE.BoxGeometry(0.06, 0.34, 14.1);
      stripeL.translate(-1.46, 1.45, 0);
      const stripeR = new THREE.BoxGeometry(0.06, 0.34, 14.1);
      stripeR.translate(1.46, 1.45, 0);
      const stripeGeom = mergeParts([normalizeGeom(stripeL), normalizeGeom(stripeR)]);

      const winL = new THREE.BoxGeometry(0.05, 0.72, 12.6);
      winL.translate(-1.46, 2.38, 0);
      const winR = new THREE.BoxGeometry(0.05, 0.72, 12.6);
      winR.translate(1.46, 2.38, 0);
      const trainWinGeom = mergeParts([normalizeGeom(winL), normalizeGeom(winR)]);

      const noseGeom = new THREE.CylinderGeometry(0.45, 1.42, 3.2, 8);
      noseGeom.rotateX(Math.PI * 0.5);
      noseGeom.scale(1.0, 0.85, 1.0);
      noseGeom.translate(0, 1.55, 8.2);

      const trainBodyMesh = setupInstanced(
        root,
        carGeom,
        new THREE.MeshStandardMaterial({ color: '#f3f4f6', roughness: 0.34, metalness: 0.18 }),
        totalCars,
      );
      const trainStripeMesh = setupInstanced(
        root,
        stripeGeom,
        new THREE.MeshStandardMaterial({ color: '#c41e27', roughness: 0.42 }),
        totalCars,
      );
      const trainWinMesh = setupInstanced(root, trainWinGeom, tramWinMat, totalCars);
      const trainNoseMesh = setupInstanced(
        root,
        noseGeom,
        new THREE.MeshStandardMaterial({ color: '#f3f4f6', roughness: 0.32, metalness: 0.2 }),
        placedTrains.length * 2,
      );
      const trainShadowMesh = setupInstanced(root, shadowGeom, shadowMat, totalCars);

      let noseIdx = 0;
      for (let ti = 0; ti < placedTrains.length; ti++) {
        const cars = placedTrains[ti];
        for (let ci = 0; ci < cars.length; ci++) {
          const seg = cars[ci];
          const yaw = Math.atan2(seg.dx, seg.dz);
          const instIdx = ti * TRAIN_CARS + ci;

          _pos.set(seg.x, seg.y, seg.z);
          _euler.set(seg.pitch, yaw, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _scale.set(1, 1, 1);
          _mat4.compose(_pos, _quat, _scale);

          trainBodyMesh.setMatrixAt(instIdx, _mat4);
          trainStripeMesh.setMatrixAt(instIdx, _mat4);
          trainWinMesh.setMatrixAt(instIdx, _mat4);

          if (ci === 0) {
            trainNoseMesh.setMatrixAt(noseIdx++, _mat4);
          }
          if (ci === cars.length - 1) {
            _euler.set(-seg.pitch, yaw + Math.PI, 0, 'YXZ');
            _quat.setFromEuler(_euler);
            _mat4.compose(_pos, _quat, _scale);
            trainNoseMesh.setMatrixAt(noseIdx++, _mat4);
          }

          _pos.set(seg.x, seg.y + 0.08, seg.z);
          _euler.set(0, yaw, 0);
          _quat.setFromEuler(_euler);
          _scale.set(3.4, 1, 15.2);
          _mat4.compose(_pos, _quat, _scale);
          trainShadowMesh.setMatrixAt(instIdx, _mat4);
        }
      }
      trainBodyMesh.instanceMatrix.needsUpdate = true;
      trainStripeMesh.instanceMatrix.needsUpdate = true;
      trainWinMesh.instanceMatrix.needsUpdate = true;
      trainNoseMesh.instanceMatrix.needsUpdate = true;
      trainShadowMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // =========================================================================
  // 6. STATIC AIRCRAFT AT FLUGPLATZ FREIBURG (EDTF)
  // =========================================================================
  {
    interface PlaneSpec {
      x: number;
      z: number;
      yaw: number;
      scale: number;
      stripeColor: string;
    }
    const planes: PlaneSpec[] = [
      // Apron parked row along Flugplatz terminal / hangars
      { x: -1268, z: -2845, yaw: -1.22, scale: 1.0, stripeColor: '#1d5da8' },
      { x: -1282, z: -2790, yaw: -1.22, scale: 1.15, stripeColor: '#c42b2b' },
      { x: -1296, z: -2735, yaw: -1.22, scale: 0.95, stripeColor: '#207a4c' },
      { x: -1310, z: -2680, yaw: -1.22, scale: 1.2, stripeColor: '#d4821c' },
      // Runway 16/34 lined-up & taxiing regional aircraft
      { x: -1425, z: -2540, yaw: -0.34, scale: 1.45, stripeColor: '#1d5da8' },
      { x: -1498, z: -2820, yaw: -0.34, scale: 1.35, stripeColor: '#c42b2b' },
    ];

    const fuselage = new THREE.CylinderGeometry(0.75, 0.55, 11.2, 10);
    fuselage.rotateX(Math.PI * 0.5);
    fuselage.translate(0, 1.85, 0);
    const noseCone = new THREE.ConeGeometry(0.75, 2.2, 10);
    noseCone.rotateX(Math.PI * 0.5);
    noseCone.translate(0, 1.85, 6.7);
    const mainWing = new THREE.BoxGeometry(14.8, 0.24, 2.1);
    mainWing.translate(0, 1.75, 0.6);
    const tailWing = new THREE.BoxGeometry(4.8, 0.16, 1.1);
    tailWing.translate(0, 2.0, -4.9);
    const tailFin = new THREE.BoxGeometry(0.18, 2.2, 1.6);
    tailFin.rotateX(-0.28);
    tailFin.translate(0, 2.95, -4.8);
    const planeBodyGeom = mergeParts([
      normalizeGeom(fuselage),
      normalizeGeom(noseCone),
      normalizeGeom(mainWing),
      normalizeGeom(tailWing),
      normalizeGeom(tailFin),
    ]);

    const cockpitGeom = new THREE.BoxGeometry(1.1, 0.62, 1.65);
    cockpitGeom.translate(0, 2.38, 4.1);

    const stripeGeom = new THREE.BoxGeometry(1.56, 0.26, 8.6);
    stripeGeom.translate(0, 1.9, -0.4);

    const planeBodyMesh = setupInstanced(
      root,
      planeBodyGeom,
      new THREE.MeshStandardMaterial({ color: '#f5f6f8', roughness: 0.32, metalness: 0.22 }),
      planes.length,
    );
    const planeCockpitMesh = setupInstanced(root, cockpitGeom, tramWinMat, planes.length);
    const planeStripeMesh = setupInstanced(
      root,
      stripeGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }),
      planes.length,
    );
    const planeShadowMesh = setupInstanced(root, shadowGeom, shadowMat, planes.length);

    for (let i = 0; i < planes.length; i++) {
      const p = planes[i];
      const y = heightAt(p.x, p.z);
      _pos.set(p.x, y, p.z);
      _euler.set(0, p.yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _scale.set(p.scale, p.scale, p.scale);
      _mat4.compose(_pos, _quat, _scale);

      planeBodyMesh.setMatrixAt(i, _mat4);
      planeCockpitMesh.setMatrixAt(i, _mat4);
      planeStripeMesh.setMatrixAt(i, _mat4);
      _color.set(p.stripeColor);
      planeStripeMesh.setColorAt(i, _color);

      _pos.set(p.x, y + 0.1, p.z);
      _scale.set(14.5 * p.scale, 1, 13.5 * p.scale);
      _mat4.compose(_pos, _quat, _scale);
      planeShadowMesh.setMatrixAt(i, _mat4);
    }
    planeBodyMesh.instanceMatrix.needsUpdate = true;
    planeCockpitMesh.instanceMatrix.needsUpdate = true;
    planeStripeMesh.instanceMatrix.needsUpdate = true;
    planeShadowMesh.instanceMatrix.needsUpdate = true;
    if (planeStripeMesh.instanceColor) planeStripeMesh.instanceColor.needsUpdate = true;
  }

  let lastNight = -1;
  const setNight = (rawNight: number): void => {
    const night = Math.max(0, Math.min(1, rawNight));
    if (Math.abs(night - lastNight) < 1e-4) return;
    lastNight = night;
    const nightLight = THREE.MathUtils.smoothstep(night, 0.08, 0.65);
    tramWinMat.emissiveIntensity = nightLight * 1.15;
    headlightMat.emissiveIntensity = 0.1 + nightLight * 2.1;
    taillightMat.emissiveIntensity = 0.12 + nightLight * 1.8;
    bikeLightMat.emissiveIntensity = 0.1 + nightLight * 1.7;
    headsignMat.emissiveIntensity = 0.62 + nightLight * 0.85;
    shadowMat.opacity = 0.42 * (1 - 0.65 * night);
  };

  setNight(0);

  return {
    setNight,
    setVisible(nextVisible: boolean): void {
      root.visible = nextVisible;
    },
  };
}
