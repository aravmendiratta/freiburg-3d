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
  reverseIdx: number;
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

const HASH_BUCKETS = 4096;
const CAR_HASH_CELL = 14;
const TRAM_TRAIL_LEN = 64;
const TRAM_TRAIL_MASK = TRAM_TRAIL_LEN - 1;
const TRAM_SEG_COUNT = 4;
const TRAM_SEG_SPACING = 7.2;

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

  // Match Wiwilíbrücke steel truss deck over the rail corridor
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
        reverseIdx: -1,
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
          reverseIdx: fwdIdx,
        });
        edges[fwdIdx].reverseIdx = revIdx;
        nodes[to].out.push(revIdx);
      }
    }
  }

  return { nodes, edges };
}

function chooseNextEdge(
  graph: RoutingGraph,
  currentEdgeIdx: number,
  rand: () => number,
): number {
  const edge = graph.edges[currentEdgeIdx];
  const node = graph.nodes[edge.to];
  const outs = node.out;
  if (outs.length === 0) {
    return edge.reverseIdx >= 0 ? edge.reverseIdx : currentEdgeIdx;
  }
  if (outs.length === 1) {
    return outs[0];
  }

  let totalWeight = 0;
  let validCount = 0;
  for (let i = 0; i < outs.length; i++) {
    const candIdx = outs[i];
    const cand = graph.edges[candIdx];
    const dot = edge.dx * cand.dx + edge.dz * cand.dz;
    if (dot < -0.78 && outs.length > 1) continue;
    const w = dot > 0.6 ? 4.0 : dot > 0.0 ? 1.8 : 0.7;
    totalWeight += w;
    validCount++;
  }

  if (validCount === 0) {
    return outs[Math.floor(rand() * outs.length) % outs.length];
  }

  let pick = rand() * totalWeight;
  for (let i = 0; i < outs.length; i++) {
    const candIdx = outs[i];
    const cand = graph.edges[candIdx];
    const dot = edge.dx * cand.dx + edge.dz * cand.dz;
    if (dot < -0.78 && outs.length > 1) continue;
    const w = dot > 0.6 ? 4.0 : dot > 0.0 ? 1.8 : 0.7;
    pick -= w;
    if (pick <= 0) return candIdx;
  }
  return outs[0];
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
  // White upper passenger cabin + white roof HVAC pod + front destination visor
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
  // VAG Freiburg crimson lower skirt + bogie apron + bellows connector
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
  const windshield = new THREE.BoxGeometry(1.92, 1.04, 0.1);
  windshield.translate(0, 2.24, 3.27);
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

export function createTraffic(
  scene: THREE.Scene,
  city: CityData,
  heightAt: TerrainSampler,
  lite: boolean,
): { update(dt: number, night: number): void; setVisible(visible: boolean): void } {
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

  // Build routing graphs from city.lines
  const tramGraph = buildGraph(city.lines, heightAt, {
    match: (l) => l.k === 'tram',
    snapDist: 1.2,
    respectOneway: true,
  });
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
  // 1. VAG FREIBURG TRAMS (18 desktop / 10 lite, 4 articulated segments each)
  // =========================================================================
  const tramCount = tramGraph.edges.length > 0 ? (lite ? 10 : 18) : 0;
  const tramSegTotal = tramCount * TRAM_SEG_COUNT;
  const tramEdge = new Int32Array(tramCount);
  const tramDist = new Float32Array(tramCount);
  const tramSpeed = new Float32Array(tramCount);
  const tramCruise = new Float32Array(tramCount);
  const tramTrailX = new Float32Array(tramCount * TRAM_TRAIL_LEN);
  const tramTrailY = new Float32Array(tramCount * TRAM_TRAIL_LEN);
  const tramTrailZ = new Float32Array(tramCount * TRAM_TRAIL_LEN);
  const tramTrailHead = new Int32Array(tramCount);
  const tramLastX = new Float32Array(tramCount);
  const tramLastZ = new Float32Array(tramCount);
  const tramHeadX = new Float32Array(tramCount);
  const tramHeadY = new Float32Array(tramCount);
  const tramHeadZ = new Float32Array(tramCount);
  const tramDirX = new Float32Array(tramCount);
  const tramDirZ = new Float32Array(tramCount);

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

  let tramLowerMesh: THREE.InstancedMesh | null = null;
  let tramUpperMesh: THREE.InstancedMesh | null = null;
  let tramWinMesh: THREE.InstancedMesh | null = null;
  let tramHeadMesh: THREE.InstancedMesh | null = null;
  let tramTailMesh: THREE.InstancedMesh | null = null;
  let tramShadowMesh: THREE.InstancedMesh | null = null;

  const advanceTramHead = (i: number, stepDist: number): void => {
    let eIdx = tramEdge[i];
    let d = tramDist[i] + stepDist;
    let edge = tramGraph.edges[eIdx];
    let guard = 0;
    while (d > edge.len && guard < 12) {
      d -= edge.len;
      eIdx = chooseNextEdge(tramGraph, eIdx, rand);
      edge = tramGraph.edges[eIdx];
      guard++;
    }
    if (d > edge.len) d = edge.len;
    tramEdge[i] = eIdx;
    tramDist[i] = d;
    const t = d / edge.len;
    const x = edge.ax + edge.dx * d;
    const z = edge.az + edge.dz * d;
    const y = edge.ay + (edge.by - edge.ay) * t;
    tramHeadX[i] = x;
    tramHeadY[i] = y;
    tramHeadZ[i] = z;
    tramDirX[i] = edge.dx;
    tramDirZ[i] = edge.dz;

    if (Math.hypot(x - tramLastX[i], z - tramLastZ[i]) >= 0.9) {
      const nextHead = (tramTrailHead[i] + 1) & TRAM_TRAIL_MASK;
      tramTrailHead[i] = nextHead;
      const slot = i * TRAM_TRAIL_LEN + nextHead;
      tramTrailX[slot] = x;
      tramTrailY[slot] = y;
      tramTrailZ[slot] = z;
      tramLastX[i] = x;
      tramLastZ[i] = z;
    }
  };

  if (tramCount > 0) {
    tramLowerMesh = setupInstanced(
      root,
      makeTramLowerGeom(),
      new THREE.MeshStandardMaterial({ color: '#c8232c', roughness: 0.45, metalness: 0.12 }),
      tramSegTotal,
    );
    tramUpperMesh = setupInstanced(
      root,
      makeTramUpperGeom(),
      new THREE.MeshStandardMaterial({ color: '#f4f3ee', roughness: 0.42, metalness: 0.08 }),
      tramSegTotal,
    );
    tramWinMesh = setupInstanced(root, makeTramWindowsGeom(), tramWinMat, tramSegTotal);
    tramHeadMesh = setupInstanced(
      root,
      makeDualLightGeom(3.32, 0.85, 0.78, 0.15),
      headlightMat,
      tramCount,
    );
    tramTailMesh = setupInstanced(
      root,
      makeDualLightGeom(-3.32, 0.85, 0.78, 0.14),
      taillightMat,
      tramCount,
    );
    tramShadowMesh = setupInstanced(root, shadowGeom, shadowMat, tramSegTotal);

    // Pre-populate each tram's trail ring buffer along the track
    for (let i = 0; i < tramCount; i++) {
      const eIdx = Math.floor(rand() * tramGraph.edges.length) % tramGraph.edges.length;
      const edge = tramGraph.edges[eIdx];
      tramEdge[i] = eIdx;
      tramDist[i] = rand() * edge.len;
      tramCruise[i] = 9.2 + rand() * 3.0;
      tramSpeed[i] = tramCruise[i];

      const t = tramDist[i] / edge.len;
      const sx = edge.ax + edge.dx * tramDist[i];
      const sz = edge.az + edge.dz * tramDist[i];
      const sy = edge.ay + (edge.by - edge.ay) * t;
      for (let k = 0; k < TRAM_TRAIL_LEN; k++) {
        const slot = i * TRAM_TRAIL_LEN + k;
        tramTrailX[slot] = sx;
        tramTrailY[slot] = sy;
        tramTrailZ[slot] = sz;
      }
      tramLastX[i] = sx;
      tramLastZ[i] = sz;
      tramHeadX[i] = sx;
      tramHeadY[i] = sy;
      tramHeadZ[i] = sz;
      for (let step = 0; step < 36; step++) {
        advanceTramHead(i, 0.95);
      }
    }
  }

  // =========================================================================
  // 2. FREIBURG CYCLISTS (240 desktop / 100 lite)
  // =========================================================================
  const cycleCount = cycleGraph.edges.length > 0 ? (lite ? 100 : 240) : 0;
  const cycEdge = new Int32Array(cycleCount);
  const cycDist = new Float32Array(cycleCount);
  const cycSpeed = new Float32Array(cycleCount);
  const cycSideOff = new Float32Array(cycleCount);

  const bikeLightMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.2,
    emissive: '#fff4d4',
    emissiveIntensity: 0.15,
  });

  let cycFrameMesh: THREE.InstancedMesh | null = null;
  let cycJacketMesh: THREE.InstancedMesh | null = null;
  let cycHeadMesh: THREE.InstancedMesh | null = null;
  let cycLightMesh: THREE.InstancedMesh | null = null;
  let cycShadowMesh: THREE.InstancedMesh | null = null;

  // Prefer cycle-tagged edges & Wiwilíbrücke area for cyclist spawning
  const cycleOnlyIndices: number[] = [];
  for (let i = 0; i < cycleGraph.edges.length; i++) {
    const e = cycleGraph.edges[i];
    if (e.isBridge || e.width >= 2.0) cycleOnlyIndices.push(i);
  }

  if (cycleCount > 0) {
    cycFrameMesh = setupInstanced(
      root,
      makeBikeFrameGeom(),
      new THREE.MeshStandardMaterial({ color: '#2b3238', roughness: 0.52, metalness: 0.55 }),
      cycleCount,
    );
    cycJacketMesh = setupInstanced(
      root,
      makeCyclistBodyGeom(),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }),
      cycleCount,
    );
    const helmGeom = new THREE.SphereGeometry(0.15, 7, 6);
    helmGeom.translate(0, 1.56, 0.1);
    cycHeadMesh = setupInstanced(
      root,
      helmGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
      cycleCount,
    );
    const tinyLight = new THREE.BoxGeometry(0.09, 0.08, 0.12);
    tinyLight.translate(0, 0.96, 0.44);
    cycLightMesh = setupInstanced(root, tinyLight, bikeLightMat, cycleCount);
    cycShadowMesh = setupInstanced(root, shadowGeom, shadowMat, cycleCount);

    const jacketPalette = [
      '#2c5d8a',
      '#c2523e',
      '#d49d35',
      '#3c7a5c',
      '#7a3846',
      '#414852',
      '#2f7b85',
      '#bf6d3b',
    ];
    const helmetPalette = ['#e5e7eb', '#272b30', '#d4a13c', '#3c6e91', '#b8483c'];

    for (let i = 0; i < cycleCount; i++) {
      const pool = cycleOnlyIndices.length > 0 && rand() < 0.85 ? cycleOnlyIndices : null;
      const eIdx = pool
        ? pool[Math.floor(rand() * pool.length) % pool.length]
        : Math.floor(rand() * cycleGraph.edges.length) % cycleGraph.edges.length;
      const edge = cycleGraph.edges[eIdx];
      cycEdge[i] = eIdx;
      cycDist[i] = rand() * edge.len;
      cycSpeed[i] = 4.2 + rand() * 2.4;
      cycSideOff[i] = Math.min(0.85, edge.width * 0.24) * (0.75 + rand() * 0.4);

      _color.set(jacketPalette[i % jacketPalette.length]);
      cycJacketMesh.setColorAt(i, _color);
      _color.set(helmetPalette[i % helmetPalette.length]);
      cycHeadMesh.setColorAt(i, _color);
    }
    if (cycJacketMesh.instanceColor) cycJacketMesh.instanceColor.needsUpdate = true;
    if (cycHeadMesh.instanceColor) cycHeadMesh.instanceColor.needsUpdate = true;
  }

  // =========================================================================
  // 3. QUEUEING CARS (350 desktop / 160 lite) with Spatial-Hash Gap-Braking
  // =========================================================================
  const carCount = roadGraph.edges.length > 0 ? (lite ? 160 : 350) : 0;
  const carEdge = new Int32Array(carCount);
  const carDist = new Float32Array(carCount);
  const carSpeed = new Float32Array(carCount);
  const carCruise = new Float32Array(carCount);
  const carX = new Float32Array(carCount);
  const carY = new Float32Array(carCount);
  const carZ = new Float32Array(carCount);
  const carDirX = new Float32Array(carCount);
  const carDirZ = new Float32Array(carCount);
  const carYaw = new Float32Array(carCount);
  const carPitch = new Float32Array(carCount);
  const hashHead = new Int32Array(HASH_BUCKETS);
  const hashNext = new Int32Array(carCount);

  let carBodyMesh: THREE.InstancedMesh | null = null;
  let carCabinMesh: THREE.InstancedMesh | null = null;
  let carHeadMesh: THREE.InstancedMesh | null = null;
  let carTailMesh: THREE.InstancedMesh | null = null;
  let carShadowMesh: THREE.InstancedMesh | null = null;

  const wideRoadIndices: number[] = [];
  for (let i = 0; i < roadGraph.edges.length; i++) {
    if (roadGraph.edges[i].width >= 6.0) wideRoadIndices.push(i);
  }

  if (carCount > 0) {
    carBodyMesh = setupInstanced(
      root,
      makeCarBodyGeom(),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.34, metalness: 0.45 }),
      carCount,
    );
    const cabinGeom = new THREE.BoxGeometry(1.52, 0.56, 2.05);
    cabinGeom.translate(0, 1.14, -0.18);
    carCabinMesh = setupInstanced(
      root,
      cabinGeom,
      new THREE.MeshStandardMaterial({ color: '#1f2832', roughness: 0.14, metalness: 0.78 }),
      carCount,
    );
    carHeadMesh = setupInstanced(
      root,
      makeDualLightGeom(2.09, 0.62, 0.64, 0.12),
      headlightMat,
      carCount,
    );
    carTailMesh = setupInstanced(
      root,
      makeDualLightGeom(-2.09, 0.66, 0.64, 0.12),
      taillightMat,
      carCount,
    );
    carShadowMesh = setupInstanced(root, shadowGeom, shadowMat, carCount);

    const carPalette = [
      '#d5d8dc',
      '#46505c',
      '#243347',
      '#edece6',
      '#7a2828',
      '#2f4d3d',
      '#8b8f94',
      '#b3583a',
      '#23272e',
    ];

    for (let i = 0; i < carCount; i++) {
      const pool = wideRoadIndices.length > 0 && rand() < 0.72 ? wideRoadIndices : null;
      const eIdx = pool
        ? pool[Math.floor(rand() * pool.length) % pool.length]
        : Math.floor(rand() * roadGraph.edges.length) % roadGraph.edges.length;
      const edge = roadGraph.edges[eIdx];
      carEdge[i] = eIdx;
      carDist[i] = rand() * edge.len;
      carCruise[i] = (edge.width >= 8 ? 11.5 : 8.5) + rand() * 3.0;
      carSpeed[i] = carCruise[i];

      const t = carDist[i] / edge.len;
      const laneOff = Math.min(2.15, Math.max(1.1, edge.width * 0.24));
      carX[i] = edge.ax + edge.dx * carDist[i] - edge.dz * laneOff;
      carZ[i] = edge.az + edge.dz * carDist[i] + edge.dx * laneOff;
      carY[i] = edge.ay + (edge.by - edge.ay) * t;
      carDirX[i] = edge.dx;
      carDirZ[i] = edge.dz;
      carYaw[i] = Math.atan2(edge.dx, edge.dz);
      carPitch[i] = -Math.atan2(edge.by - edge.ay, edge.len);

      _color.set(carPalette[i % carPalette.length]);
      carBodyMesh.setColorAt(i, _color);
    }
    if (carBodyMesh.instanceColor) carBodyMesh.instanceColor.needsUpdate = true;
  }

  // =========================================================================
  // 4. PEDESTRIANS (1,400 desktop / 500 lite) with Stride Phase
  // =========================================================================
  const pedCount = walkGraph.edges.length > 0 ? (lite ? 500 : 1400) : 0;
  const pedEdge = new Int32Array(pedCount);
  const pedDist = new Float32Array(pedCount);
  const pedSpeed = new Float32Array(pedCount);
  const pedPhase = new Float32Array(pedCount);
  const pedOffset = new Float32Array(pedCount);

  let pedCoatMesh: THREE.InstancedMesh | null = null;
  let pedHeadMesh: THREE.InstancedMesh | null = null;
  let pedLegLMesh: THREE.InstancedMesh | null = null;
  let pedLegRMesh: THREE.InstancedMesh | null = null;
  let pedShadowMesh: THREE.InstancedMesh | null = null;

  const altstadtWalkEdges: number[] = [];
  for (let i = 0; i < walkGraph.edges.length; i++) {
    const e = walkGraph.edges[i];
    if (Math.abs(e.ax) < 420 && Math.abs(e.az) < 420) {
      altstadtWalkEdges.push(i);
    }
  }

  if (pedCount > 0) {
    const coatGeom = new THREE.CapsuleGeometry(0.18, 0.44, 3, 6);
    coatGeom.scale(1.15, 1.0, 0.78);
    coatGeom.translate(0, 0.96, 0);
    pedCoatMesh = setupInstanced(
      root,
      coatGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }),
      pedCount,
    );

    const headGeom = new THREE.SphereGeometry(0.135, 6, 5);
    headGeom.translate(0, 1.5, 0);
    pedHeadMesh = setupInstanced(
      root,
      headGeom,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
      pedCount,
    );

    const legGeom = new THREE.BoxGeometry(0.12, 0.58, 0.14);
    legGeom.translate(0, -0.29, 0);
    const legMat = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.88 });
    pedLegLMesh = setupInstanced(root, legGeom, legMat, pedCount);
    pedLegRMesh = setupInstanced(root, legGeom, legMat, pedCount);
    pedShadowMesh = setupInstanced(root, shadowGeom, shadowMat, pedCount);

    const coatPalette = [
      '#2d3b4a',
      '#7a3832',
      '#4f5c48',
      '#8c6e4e',
      '#353a42',
      '#b0783c',
      '#584056',
      '#c7bea8',
      '#2e5e6e',
    ];
    const headPalette = ['#deb899', '#cfa282', '#996e52', '#ebd0b9', '#523b2c'];

    for (let i = 0; i < pedCount; i++) {
      const useAltstadt = altstadtWalkEdges.length > 0 && rand() < 0.7;
      const eIdx = useAltstadt
        ? altstadtWalkEdges[Math.floor(rand() * altstadtWalkEdges.length) % altstadtWalkEdges.length]
        : Math.floor(rand() * walkGraph.edges.length) % walkGraph.edges.length;
      const edge = walkGraph.edges[eIdx];
      pedEdge[i] = eIdx;
      pedDist[i] = rand() * edge.len;
      pedSpeed[i] = 1.15 + rand() * 0.5;
      pedPhase[i] = rand() * Math.PI * 2;
      pedOffset[i] = (rand() - 0.5) * Math.min(2.6, Math.max(0.8, edge.width * 0.55));

      _color.set(coatPalette[i % coatPalette.length]);
      pedCoatMesh.setColorAt(i, _color);
      _color.set(headPalette[i % headPalette.length]);
      pedHeadMesh.setColorAt(i, _color);
    }
    if (pedCoatMesh.instanceColor) pedCoatMesh.instanceColor.needsUpdate = true;
    if (pedHeadMesh.instanceColor) pedHeadMesh.instanceColor.needsUpdate = true;
  }

  // Pre-allocated scratch buffers for zero-GC tram trail interpolation
  let sX = 0;
  let sY = 0;
  let sZ = 0;
  const sampleTramTrail = (tramIdx: number, backDist: number): void => {
    const base = tramIdx * TRAM_TRAIL_LEN;
    let curIdx = tramTrailHead[tramIdx];
    let prevX = tramHeadX[tramIdx];
    let prevY = tramHeadY[tramIdx];
    let prevZ = tramHeadZ[tramIdx];
    let remain = backDist;

    for (let step = 0; step < TRAM_TRAIL_LEN - 1; step++) {
      const slot = base + curIdx;
      const nx = tramTrailX[slot];
      const ny = tramTrailY[slot];
      const nz = tramTrailZ[slot];
      const segLen = Math.hypot(prevX - nx, prevZ - nz);
      if (segLen >= remain && segLen > 1e-5) {
        const frac = remain / segLen;
        sX = prevX + (nx - prevX) * frac;
        sY = prevY + (ny - prevY) * frac;
        sZ = prevZ + (nz - prevZ) * frac;
        return;
      }
      remain -= segLen;
      prevX = nx;
      prevY = ny;
      prevZ = nz;
      curIdx = (curIdx - 1) & TRAM_TRAIL_MASK;
    }
    sX = prevX;
    sY = prevY;
    sZ = prevZ;
  };

  let visible = true;

  const update = (rawDt: number, rawNight: number): void => {
    if (!visible) return;
    const dt = rawDt > 0.05 ? 0.05 : rawDt < 0 ? 0 : rawDt;
    const night = rawNight < 0 ? 0 : rawNight > 1 ? 1 : rawNight;

    // Night emissive intensities for vehicle lighting & tram interiors
    const nightLight = THREE.MathUtils.smoothstep(night, 0.08, 0.65);
    tramWinMat.emissiveIntensity = nightLight * 1.15;
    headlightMat.emissiveIntensity = 0.1 + nightLight * 2.1;
    taillightMat.emissiveIntensity = 0.12 + nightLight * 1.8;
    bikeLightMat.emissiveIntensity = 0.1 + nightLight * 1.7;
    shadowMat.opacity = 0.42 * (1 - 0.65 * night);

    // -----------------------------------------------------------------------
    // 1. Update Articulated VAG Trams
    // -----------------------------------------------------------------------
    if (tramCount > 0 && tramLowerMesh && tramUpperMesh && tramWinMesh && tramHeadMesh && tramTailMesh && tramShadowMesh) {
      for (let i = 0; i < tramCount; i++) {
        // Maintain safe spacing behind any leading tram on the same track
        let targetV = tramCruise[i];
        for (let j = 0; j < tramCount; j++) {
          if (j === i) continue;
          const rx = tramHeadX[j] - tramHeadX[i];
          const rz = tramHeadZ[j] - tramHeadZ[i];
          const d2 = rx * rx + rz * rz;
          if (d2 > 1800) continue; // ~42 m headway check
          const fwd = rx * tramDirX[i] + rz * tramDirZ[i];
          if (fwd > 0 && fwd < 38) {
            const lat = Math.abs(-rx * tramDirZ[i] + rz * tramDirX[i]);
            const dirDot = tramDirX[i] * tramDirX[j] + tramDirZ[i] * tramDirZ[j];
            if (lat < 2.2 && dirDot > 0.65) {
              targetV = Math.min(targetV, tramCruise[i] * Math.max(0, (fwd - 30) / 8));
            }
          }
        }
        const accel = targetV < tramSpeed[i] ? 5.0 : 3.2;
        if (tramSpeed[i] < targetV) {
          tramSpeed[i] = Math.min(targetV, tramSpeed[i] + accel * dt);
        } else {
          tramSpeed[i] = Math.max(targetV, tramSpeed[i] - accel * dt);
        }

        advanceTramHead(i, tramSpeed[i] * dt);

        for (let seg = 0; seg < TRAM_SEG_COUNT; seg++) {
          const instIdx = i * TRAM_SEG_COUNT + seg;
          const centerBack = seg * TRAM_SEG_SPACING + 3.25;

          sampleTramTrail(i, centerBack - 2.2);
          const fx = sX;
          const fy = sY;
          const fz = sZ;

          sampleTramTrail(i, centerBack + 2.2);
          const rx = sX;
          const ry = sY;
          const rz = sZ;

          const cx = (fx + rx) * 0.5;
          const cy = (fy + ry) * 0.5;
          const cz = (fz + rz) * 0.5;
          const dx = fx - rx;
          const dz = fz - rz;
          const horiz = Math.hypot(dx, dz) || 1;
          const yaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(fy - ry, horiz);

          _pos.set(cx, cy, cz);
          _euler.set(pitch, yaw, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _scale.set(1, 1, 1);
          _mat4.compose(_pos, _quat, _scale);

          tramLowerMesh.setMatrixAt(instIdx, _mat4);
          tramUpperMesh.setMatrixAt(instIdx, _mat4);
          tramWinMesh.setMatrixAt(instIdx, _mat4);

          if (seg === 0) tramHeadMesh.setMatrixAt(i, _mat4);
          if (seg === TRAM_SEG_COUNT - 1) tramTailMesh.setMatrixAt(i, _mat4);

          _pos.set(cx, cy + 0.06, cz);
          _euler.set(0, yaw, 0);
          _quat.setFromEuler(_euler);
          _scale.set(2.85, 1, 7.1);
          _mat4.compose(_pos, _quat, _scale);
          tramShadowMesh.setMatrixAt(instIdx, _mat4);
        }
      }

      tramLowerMesh.instanceMatrix.needsUpdate = true;
      tramUpperMesh.instanceMatrix.needsUpdate = true;
      tramWinMesh.instanceMatrix.needsUpdate = true;
      tramHeadMesh.instanceMatrix.needsUpdate = true;
      tramTailMesh.instanceMatrix.needsUpdate = true;
      tramShadowMesh.instanceMatrix.needsUpdate = true;
    }

    // -----------------------------------------------------------------------
    // 2. Update Freiburg Cyclists
    // -----------------------------------------------------------------------
    if (cycleCount > 0 && cycFrameMesh && cycJacketMesh && cycHeadMesh && cycLightMesh && cycShadowMesh) {
      for (let i = 0; i < cycleCount; i++) {
        let eIdx = cycEdge[i];
        let d = cycDist[i] + cycSpeed[i] * dt;
        let edge = cycleGraph.edges[eIdx];
        if (d > edge.len) {
          d -= edge.len;
          eIdx = chooseNextEdge(cycleGraph, eIdx, rand);
          edge = cycleGraph.edges[eIdx];
          if (d > edge.len) d = edge.len * 0.5;
        }
        cycEdge[i] = eIdx;
        cycDist[i] = d;

        const t = d / edge.len;
        const off = cycSideOff[i];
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

        _pos.set(x, y + 0.06, z);
        _euler.set(0, yaw, 0);
        _quat.setFromEuler(_euler);
        _scale.set(0.85, 1, 1.85);
        _mat4.compose(_pos, _quat, _scale);
        cycShadowMesh.setMatrixAt(i, _mat4);
      }

      cycFrameMesh.instanceMatrix.needsUpdate = true;
      cycJacketMesh.instanceMatrix.needsUpdate = true;
      cycHeadMesh.instanceMatrix.needsUpdate = true;
      cycLightMesh.instanceMatrix.needsUpdate = true;
      cycShadowMesh.instanceMatrix.needsUpdate = true;
    }

    // -----------------------------------------------------------------------
    // 3. Update Queueing Cars with Spatial-Hash Gap-Braking (zero GC)
    // -----------------------------------------------------------------------
    if (carCount > 0 && carBodyMesh && carCabinMesh && carHeadMesh && carTailMesh && carShadowMesh) {
      hashHead.fill(-1);
      for (let i = 0; i < carCount; i++) {
        const cx = Math.floor(carX[i] / CAR_HASH_CELL);
        const cz = Math.floor(carZ[i] / CAR_HASH_CELL);
        const h = ((cx * 73856093) ^ (cz * 19349663)) & (HASH_BUCKETS - 1);
        hashNext[i] = hashHead[h];
        hashHead[h] = i;
      }

      for (let i = 0; i < carCount; i++) {
        const cx = Math.floor(carX[i] / CAR_HASH_CELL);
        const cz = Math.floor(carZ[i] / CAR_HASH_CELL);
        const dx = carDirX[i];
        const dz = carDirZ[i];
        let minFwd = 19.0;

        for (let ox = -1; ox <= 1; ox++) {
          for (let oz = -1; oz <= 1; oz++) {
            const h = (((cx + ox) * 73856093) ^ ((cz + oz) * 19349663)) & (HASH_BUCKETS - 1);
            let j = hashHead[h];
            while (j !== -1) {
              if (j !== i) {
                const rx = carX[j] - carX[i];
                const rz = carZ[j] - carZ[i];
                const d2 = rx * rx + rz * rz;
                if (d2 < 324) {
                  const fwd = rx * dx + rz * dz;
                  if (fwd > 0.1 && fwd < minFwd) {
                    const lat = Math.abs(-rx * dz + rz * dx);
                    if (lat < 1.9) {
                      const dirDot = dx * carDirX[j] + dz * carDirZ[j];
                      if (dirDot > 0.52) {
                        minFwd = fwd;
                      }
                    }
                  }
                }
              }
              j = hashNext[j];
            }
          }
        }

        const cruise = carCruise[i];
        const targetSpeed =
          minFwd < 13.5 ? cruise * Math.max(0, (minFwd - 5.2) / 8.3) : cruise;
        if (carSpeed[i] < targetSpeed) {
          carSpeed[i] = Math.min(targetSpeed, carSpeed[i] + 4.8 * dt);
        } else {
          carSpeed[i] = Math.max(targetSpeed, carSpeed[i] - 9.5 * dt);
        }

        let eIdx = carEdge[i];
        let d = carDist[i] + carSpeed[i] * dt;
        let edge = roadGraph.edges[eIdx];
        if (d > edge.len) {
          d -= edge.len;
          eIdx = chooseNextEdge(roadGraph, eIdx, rand);
          edge = roadGraph.edges[eIdx];
          if (d > edge.len) d = edge.len * 0.5;
        }
        carEdge[i] = eIdx;
        carDist[i] = d;

        const t = d / edge.len;
        const laneOff = Math.min(2.15, Math.max(1.1, edge.width * 0.24));
        const x = edge.ax + edge.dx * d - edge.dz * laneOff;
        const z = edge.az + edge.dz * d + edge.dx * laneOff;
        const y = edge.ay + (edge.by - edge.ay) * t;
        const yaw = Math.atan2(edge.dx, edge.dz);
        const pitch = -Math.atan2(edge.by - edge.ay, edge.len);

        carX[i] = x;
        carY[i] = y;
        carZ[i] = z;
        carDirX[i] = edge.dx;
        carDirZ[i] = edge.dz;
        carYaw[i] = yaw;
        carPitch[i] = pitch;

        _pos.set(x, y, z);
        _euler.set(pitch, yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);

        carBodyMesh.setMatrixAt(i, _mat4);
        carCabinMesh.setMatrixAt(i, _mat4);
        carHeadMesh.setMatrixAt(i, _mat4);
        carTailMesh.setMatrixAt(i, _mat4);

        _pos.set(x, y + 0.06, z);
        _euler.set(0, yaw, 0);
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
    }

    // -----------------------------------------------------------------------
    // 4. Update Pedestrians with Walking Stride Phase
    // -----------------------------------------------------------------------
    if (pedCount > 0 && pedCoatMesh && pedHeadMesh && pedLegLMesh && pedLegRMesh && pedShadowMesh) {
      for (let i = 0; i < pedCount; i++) {
        let eIdx = pedEdge[i];
        const spd = pedSpeed[i];
        let d = pedDist[i] + spd * dt;
        let edge = walkGraph.edges[eIdx];
        if (d > edge.len) {
          d -= edge.len;
          eIdx = chooseNextEdge(walkGraph, eIdx, rand);
          edge = walkGraph.edges[eIdx];
          if (d > edge.len) d = edge.len * 0.5;
        }
        pedEdge[i] = eIdx;
        pedDist[i] = d;
        pedPhase[i] += spd * dt * 4.8;

        const phase = pedPhase[i];
        const swing = Math.sin(phase) * 0.45;
        const bob = Math.abs(Math.sin(phase)) * 0.055;

        const t = d / edge.len;
        const off = pedOffset[i];
        const x = edge.ax + edge.dx * d - edge.dz * off;
        const z = edge.az + edge.dz * d + edge.dx * off;
        const y = edge.ay + (edge.by - edge.ay) * t;
        const yaw = Math.atan2(edge.dx, edge.dz);

        _pos.set(x, y + bob, z);
        _euler.set(0, yaw, Math.sin(phase) * 0.035, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);

        pedCoatMesh.setMatrixAt(i, _mat4);
        pedHeadMesh.setMatrixAt(i, _mat4);

        const hipX = -edge.dz * 0.095;
        const hipZ = edge.dx * 0.095;

        // Left leg
        _pos.set(x + hipX, y + 0.58 + bob * 0.5, z + hipZ);
        _euler.set(swing, yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _mat4.compose(_pos, _quat, _scale);
        pedLegLMesh.setMatrixAt(i, _mat4);

        // Right leg
        _pos.set(x - hipX, y + 0.58 + bob * 0.5, z - hipZ);
        _euler.set(-swing, yaw, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        _mat4.compose(_pos, _quat, _scale);
        pedLegRMesh.setMatrixAt(i, _mat4);

        // Soft dark contact shadow quad right above heightAt(x, z) + 0.06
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
    }
  };

  // Run one initial zero-step pose population so frame 0 renders cleanly
  update(0, 0);

  return {
    update,
    setVisible(nextVisible: boolean): void {
      visible = nextVisible;
      root.visible = nextVisible;
    },
  };
}
