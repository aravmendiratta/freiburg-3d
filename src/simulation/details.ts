import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityData, TerrainSampler } from '../types/city';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

function createAsphaltPattern(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  warmCobble: boolean,
): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  const count = warmCobble ? 420 : 520;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rand() * 128);
    const y = Math.floor(rand() * 128);
    const size = rand() > 0.78 ? 2 : 1;
    if (warmCobble) {
      tctx.fillStyle =
        rand() > 0.5 ? 'rgba(255, 244, 224, 0.065)' : 'rgba(58, 44, 34, 0.06)';
    } else {
      tctx.fillStyle =
        rand() > 0.52 ? 'rgba(240, 238, 232, 0.065)' : 'rgba(18, 20, 24, 0.075)';
    }
    tctx.fillRect(x, y, size, size);
  }

  const pattern = ctx.createPattern(tile, 'repeat');
  if (pattern && typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
    pattern.setTransform(new DOMMatrix().scale(0.18, 0.18));
  }
  return pattern;
}

function strokePolyline(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.stroke();
}

function strokeOffsetPolyline(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  offset: number,
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dz = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dz) || 1;
    const ox = (-dz / len) * offset;
    const oz = (dx / len) * offset;
    if (i === 0) {
      ctx.moveTo(pts[i][0] + ox, pts[i][1] + oz);
    } else {
      ctx.lineTo(pts[i][0] + ox, pts[i][1] + oz);
    }
  }
  ctx.stroke();
}

/**
 * Draws asphalt/cobble micro-speckle, wide-road dashed centerlines,
 * intersection zebra crosswalks, and cycle-path lane markings.
 * Assumes `ctx` already carries the world-meters transform from terrain setup.
 */
export function paintStreetDetail(
  ctx: CanvasRenderingContext2D,
  city: CityData,
  rand: () => number,
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const asphaltPattern = createAsphaltPattern(ctx, rand, false);
  const cobblePattern = createAsphaltPattern(ctx, rand, true);

  // 1. Subtle asphalt speckle on roads & cobble speckle on pedestrian plazas/alleys
  if (cobblePattern) {
    ctx.fillStyle = cobblePattern;
    for (let i = 0; i < city.areas.length; i++) {
      const area = city.areas[i];
      if (area.k !== 'plaza' || area.r.length === 0) continue;
      ctx.beginPath();
      for (let rIdx = 0; rIdx < area.r.length; rIdx++) {
        const ring = area.r[rIdx];
        if (ring.length < 3) continue;
        ctx.moveTo(ring[0][0], ring[0][1]);
        for (let k = 1; k < ring.length; k++) {
          ctx.lineTo(ring[k][0], ring[k][1]);
        }
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }

    ctx.strokeStyle = cobblePattern;
    for (let i = 0; i < city.lines.length; i++) {
      const line = city.lines[i];
      if (line.k !== 'walk' || line.p.length < 2) continue;
      ctx.lineWidth = Math.max(1.6, line.w * 0.9);
      strokePolyline(ctx, line.p);
    }
  }

  if (asphaltPattern) {
    ctx.strokeStyle = asphaltPattern;
    for (let i = 0; i < city.lines.length; i++) {
      const line = city.lines[i];
      if (line.k !== 'road' || line.p.length < 2) continue;
      ctx.lineWidth = Math.max(2.0, line.w * 0.92);
      strokePolyline(ctx, line.p);
    }
  }

  // 2. Subtle bike-lane edge markings & soft lane tint on cycle paths
  ctx.lineCap = 'butt';
  for (let i = 0; i < city.lines.length; i++) {
    const line = city.lines[i];
    if (line.k !== 'cycle' || line.p.length < 2) continue;
    const width = Math.max(1.8, line.w);

    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(186, 82, 66, 0.22)';
    ctx.lineWidth = width * 0.78;
    strokePolyline(ctx, line.p);

    ctx.strokeStyle = 'rgba(248, 248, 244, 0.58)';
    ctx.lineWidth = 0.22;
    ctx.setLineDash([1.6, 1.8]);
    const edgeOff = width * 0.36;
    strokeOffsetPolyline(ctx, line.p, edgeOff);
    strokeOffsetPolyline(ctx, line.p, -edgeOff);
  }

  // 3. Crisp white dashed center lines on wide roads (w >= 7 m)
  ctx.strokeStyle = 'rgba(247, 246, 240, 0.84)';
  ctx.lineWidth = 0.32;
  ctx.setLineDash([3.0, 3.6]);
  for (let i = 0; i < city.lines.length; i++) {
    const line = city.lines[i];
    if (line.k !== 'road' || line.w < 7 || line.p.length < 2) continue;
    strokePolyline(ctx, line.p);
  }

  // 4. Zebra crosswalk stripes near road intersections
  const nodeDegree = new Map<string, number>();
  const quantKey = (x: number, z: number): string =>
    `${Math.round(x * 0.5)},${Math.round(z * 0.5)}`;

  for (let i = 0; i < city.lines.length; i++) {
    const line = city.lines[i];
    if (line.k !== 'road' || line.p.length < 2) continue;
    const pts = line.p;
    for (let k = 0; k < pts.length; k++) {
      const inc = k === 0 || k === pts.length - 1 ? 1 : 2;
      const key = quantKey(pts[k][0], pts[k][1]);
      nodeDegree.set(key, (nodeDegree.get(key) ?? 0) + inc);
    }
  }

  const placedCrosswalks = new Set<string>();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(250, 249, 244, 0.86)';
  ctx.lineWidth = 0.52;

  const drawCrosswalk = (
    nx: number,
    nz: number,
    ox: number,
    oz: number,
    roadW: number,
  ): void => {
    const dx = ox - nx;
    const dz = oz - nz;
    const len = Math.hypot(dx, dz);
    if (len < 4.5) return;
    const tx = dx / len;
    const tz = dz / len;
    const px = -tz;
    const pz = tx;

    const back = Math.min(roadW * 0.55 + 1.8, Math.min(6.5, len * 0.42));
    const cx = nx + tx * back;
    const cz = nz + tz * back;

    const dedup = `${Math.round(cx / 6)},${Math.round(cz / 6)}`;
    if (placedCrosswalks.has(dedup)) return;
    placedCrosswalks.add(dedup);

    const span = roadW * 0.72;
    const count = Math.max(4, Math.min(9, Math.floor(span / 0.88)));
    const halfLen = 1.25;
    for (let s = 0; s < count; s++) {
      const u = count === 1 ? 0 : (s / (count - 1) - 0.5) * (span - 0.6);
      const sx = cx + px * u;
      const sz = cz + pz * u;
      ctx.beginPath();
      ctx.moveTo(sx - tx * halfLen, sz - tz * halfLen);
      ctx.lineTo(sx + tx * halfLen, sz + tz * halfLen);
      ctx.stroke();
    }
  };

  for (let i = 0; i < city.lines.length; i++) {
    const line = city.lines[i];
    if (line.k !== 'road' || line.w < 5.5 || line.p.length < 2) continue;
    const pts = line.p;
    for (let k = 0; k < pts.length; k++) {
      const deg = nodeDegree.get(quantKey(pts[k][0], pts[k][1])) ?? 0;
      if (deg < 3) continue;
      if (k > 0) {
        drawCrosswalk(pts[k][0], pts[k][1], pts[k - 1][0], pts[k - 1][1], line.w);
      }
      if (k + 1 < pts.length) {
        drawCrosswalk(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], line.w);
      }
    }
  }

  ctx.restore();
}

function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index !== null ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (g.hasAttribute('uv')) g.deleteAttribute('uv');
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  return g;
}

function displaceIcosahedron(
  geom: THREE.BufferGeometry,
  seed: number,
  amp: number,
): THREE.BufferGeometry {
  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 3.1 + seed) * Math.cos(y * 2.7 - seed * 0.5) * Math.sin(z * 3.5 + seed * 1.3);
    const f = 1 + n * amp;
    pos.setXYZ(i, x * f, y * f, z * f);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function buildBroadleafCrownGeom(lite: boolean): THREE.BufferGeometry {
  if (lite) {
    const single = displaceIcosahedron(new THREE.IcosahedronGeometry(0.34, 1), 1.7, 0.14);
    single.scale(1.0, 0.88, 1.0);
    single.translate(0, 0.72, 0);
    return normalizeForMerge(single);
  }

  const clumps: [number, number, number, number, number][] = [
    [0.0, 0.78, 0.0, 0.28, 1.1],
    [0.18, 0.68, 0.1, 0.22, 2.3],
    [-0.17, 0.67, 0.12, 0.21, 3.7],
    [0.09, 0.66, -0.18, 0.21, 5.1],
    [-0.14, 0.7, -0.15, 0.2, 6.4],
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < clumps.length; i++) {
    const [cx, cy, cz, r, seed] = clumps[i];
    const g = displaceIcosahedron(new THREE.IcosahedronGeometry(r, 1), seed, 0.13);
    g.scale(1.04, 0.9, 1.04);
    g.translate(cx, cy, cz);
    parts.push(normalizeForMerge(g));
  }
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  merged.computeVertexNormals();
  return merged;
}

function buildConiferCrownGeom(lite: boolean): THREE.BufferGeometry {
  const segs = lite ? 6 : 7;
  const tiers: [number, number, number][] = [
    [0.29, 0.44, 0.42], // radius, height, centerY
    [0.23, 0.4, 0.66],
    [0.15, 0.34, 0.87],
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers.length; i++) {
    const [r, h, cy] = tiers[i];
    const c = new THREE.ConeGeometry(r, h, segs);
    c.rotateY(i * 0.42);
    c.translate(0, cy, 0);
    parts.push(normalizeForMerge(c));
  }
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * Instantiates urban broadleaf trees and Black Forest conifers from flattened
 * `[x, z, scale, kind]` entries using at most 4 InstancedMesh draw calls.
 */
export function plantTrees(
  scene: THREE.Scene,
  trees: number[],
  heightAt: TerrainSampler,
  lite: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'freiburg-trees';
  scene.add(group);

  const totalEntries = Math.floor(trees.length / 4);
  if (totalEntries === 0) return group;

  // Detect whether `scale` is encoded as ~1.0 multiplier or meter height
  const sampleLimit = Math.min(totalEntries, 256);
  let sumScale = 0;
  for (let i = 0; i < sampleLimit; i++) {
    sumScale += Math.abs(trees[i * 4 + 2]) || 1;
  }
  const avgScale = sumScale / sampleLimit;
  const unitFactor = avgScale > 3.0 ? 1.0 : 9.2;

  let broadleafCount = 0;
  let coniferCount = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (trees[i * 4 + 3] === 1) {
      coniferCount++;
    } else {
      broadleafCount++;
    }
  }

  const broadleafPalette = [
    '#528044',
    '#638e4a',
    '#436e3d',
    '#709850',
    '#3e663f',
    '#598548',
  ];
  const coniferPalette = ['#1d3b26', '#24452e', '#17311f', '#2a4b32', '#1f3f29'];

  let broadTrunks: THREE.InstancedMesh | null = null;
  let broadCrowns: THREE.InstancedMesh | null = null;
  if (broadleafCount > 0) {
    const trunkGeom = new THREE.CylinderGeometry(0.032, 0.056, 0.56, lite ? 5 : 6);
    trunkGeom.translate(0, 0.25, 0);
    const crownGeom = buildBroadleafCrownGeom(lite);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5c4738',
      roughness: 0.92,
      metalness: 0.02,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.85,
      metalness: 0.02,
    });

    broadTrunks = new THREE.InstancedMesh(trunkGeom, trunkMat, broadleafCount);
    broadTrunks.castShadow = false;
    broadTrunks.receiveShadow = false;
    broadTrunks.frustumCulled = false;

    broadCrowns = new THREE.InstancedMesh(crownGeom, crownMat, broadleafCount);
    broadCrowns.castShadow = false;
    broadCrowns.receiveShadow = false;
    broadCrowns.frustumCulled = false;

    group.add(broadTrunks, broadCrowns);
  }

  let coniTrunks: THREE.InstancedMesh | null = null;
  let coniCrowns: THREE.InstancedMesh | null = null;
  if (coniferCount > 0) {
    const trunkGeom = new THREE.CylinderGeometry(0.026, 0.052, 0.44, 5);
    trunkGeom.translate(0, 0.2, 0);
    const crownGeom = buildConiferCrownGeom(lite);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#423228',
      roughness: 0.94,
      metalness: 0.02,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
    });

    coniTrunks = new THREE.InstancedMesh(trunkGeom, trunkMat, coniferCount);
    coniTrunks.castShadow = false;
    coniTrunks.receiveShadow = true;
    coniTrunks.frustumCulled = false;

    coniCrowns = new THREE.InstancedMesh(crownGeom, crownMat, coniferCount);
    coniCrowns.castShadow = false; // Distant mountain conifers skip shadow passes for 60 FPS
    coniCrowns.receiveShadow = true;
    coniCrowns.frustumCulled = false;

    group.add(coniTrunks, coniCrowns);
  }

  const exclZones: [number, number, number][] = [
    [0.6, 39.1, 14],
    [51.6, 39.1, 28],
    [34.5, 104.5, 18],
    [-242.7, 242.8, 12],
    [142.6, 331.9, 12],
    [726.3, 95.7, 10],
    [-1139.1, -128.2, 24],
  ];

  let bi = 0;
  let ci = 0;
  for (let i = 0; i < totalEntries; i++) {
    const base = i * 4;
    const x = trees[base];
    const z = trees[base + 1];
    const rawScale = Math.max(0.35, trees[base + 2]);
    const kind = trees[base + 3];

    let blocked = false;
    for (let e = 0; e < exclZones.length; e++) {
      const [ex, ez, er] = exclZones[e];
      if (Math.hypot(x - ex, z - ez) < er) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const h = rawScale * unitFactor * (kind === 1 ? 1.32 : 1.0);
    const y = heightAt(x, z) - 0.14;

    // Deterministic pseudo-random variation from tree coordinates
    const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
    const frac = hash - Math.floor(hash);
    const yaw = frac * Math.PI * 2;
    const widthScale = h * (0.9 + ((hash * 7) % 1) * 0.22);

    _pos.set(x, y, z);
    _euler.set(0, yaw, 0);
    _quat.setFromEuler(_euler);
    _scale.set(widthScale, h, widthScale);
    _mat4.compose(_pos, _quat, _scale);

    if (kind === 1 && coniTrunks && coniCrowns) {
      coniTrunks.setMatrixAt(ci, _mat4);
      coniCrowns.setMatrixAt(ci, _mat4);
      const pal = coniferPalette[Math.floor(frac * coniferPalette.length) % coniferPalette.length];
      _color.set(pal);
      coniCrowns.setColorAt(ci, _color);
      ci++;
    } else if (broadTrunks && broadCrowns) {
      broadTrunks.setMatrixAt(bi, _mat4);
      broadCrowns.setMatrixAt(bi, _mat4);
      const pal =
        broadleafPalette[Math.floor(frac * broadleafPalette.length) % broadleafPalette.length];
      _color.set(pal);
      broadCrowns.setColorAt(bi, _color);
      bi++;
    }
  }

  if (broadTrunks && broadCrowns) {
    broadTrunks.count = bi;
    broadCrowns.count = bi;
    broadTrunks.instanceMatrix.needsUpdate = true;
    broadCrowns.instanceMatrix.needsUpdate = true;
    if (broadCrowns.instanceColor) broadCrowns.instanceColor.needsUpdate = true;
  }
  if (coniTrunks && coniCrowns) {
    coniTrunks.count = ci;
    coniCrowns.count = ci;
    coniTrunks.instanceMatrix.needsUpdate = true;
    coniCrowns.instanceMatrix.needsUpdate = true;
    if (coniCrowns.instanceColor) coniCrowns.instanceColor.needsUpdate = true;
  }

  return group;
}

function buildChimneyGeom(): THREE.BufferGeometry {
  const stack = new THREE.BoxGeometry(0.68, 1.85, 0.68);
  stack.translate(0, 0.25, 0);
  const crown = new THREE.BoxGeometry(0.84, 0.16, 0.84);
  crown.translate(0, 1.18, 0);
  const pot = new THREE.CylinderGeometry(0.14, 0.17, 0.28, 6);
  pot.translate(0, 1.38, 0);

  const parts = [normalizeForMerge(stack), normalizeForMerge(crown), normalizeForMerge(pot)];
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  merged.computeVertexNormals();
  return merged;
}

function buildHvacGeom(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(1.75, 0.95, 1.25);
  body.translate(0, 0.45, 0);
  const shroud = new THREE.CylinderGeometry(0.42, 0.44, 0.22, 10);
  shroud.translate(-0.32, 1.02, 0);
  const vent = new THREE.BoxGeometry(0.55, 0.16, 0.85);
  vent.translate(0.48, 0.98, 0);

  const parts = [normalizeForMerge(body), normalizeForMerge(shroud), normalizeForMerge(vent)];
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * Adds instanced brick chimneys on large pitched roofs (`styles === 0`) and
 * HVAC/skylight units on large flat roofs (`styles === 1`), skipping landmark
 * (`marks > 0`) and solar (`styles === 7`) roof facets.
 */
export function addRooftops(
  scene: THREE.Scene,
  positions: Float32Array,
  styles: Float32Array | Uint8Array,
  marks: Float32Array | Uint8Array,
  rand: () => number,
  lite: boolean,
): void {
  const vertexCount = Math.floor(positions.length / 3);
  const triCount = Math.floor(vertexCount / 3);
  if (triCount === 0) return;

  const stylesPerVertex = styles.length >= vertexCount;
  const marksPerVertex = marks.length >= vertexCount;

  const chimneyMatrices: THREE.Matrix4[] = [];
  const hvacMatrices: THREE.Matrix4[] = [];
  const skylightMatrices: THREE.Matrix4[] = [];

  const chimneyCells = new Set<string>();
  const flatCells = new Set<string>();
  const pitchedStep = lite ? 15 : 11;
  const flatStep = lite ? 17 : 12;

  for (let t = 0; t < triCount; t++) {
    const vIdx = t * 3;
    const sIdx = stylesPerVertex ? vIdx : t;
    const mIdx = marksPerVertex ? vIdx : t;

    const style = styles[sIdx];
    if (style === 7 || (marks[mIdx] ?? 0) > 0) continue;
    if (style !== 0 && style !== 1) continue;

    const pIdx = t * 9;
    _vA.set(positions[pIdx], positions[pIdx + 1], positions[pIdx + 2]);
    _vB.set(positions[pIdx + 3], positions[pIdx + 4], positions[pIdx + 5]);
    _vC.set(positions[pIdx + 6], positions[pIdx + 7], positions[pIdx + 8]);

    _e1.subVectors(_vB, _vA);
    _e2.subVectors(_vC, _vA);
    _normal.crossVectors(_e1, _e2);
    const area = 0.5 * _normal.length();
    if (area < 14) continue;

    _normal.normalize();
    const cx = (_vA.x + _vB.x + _vC.x) / 3;
    const cy = (_vA.y + _vB.y + _vC.y) / 3;
    const cz = (_vA.z + _vB.z + _vC.z) / 3;

    if (style === 0) {
      // Pitched roof facet -> brick chimney
      if (_normal.y < 0.28 || _normal.y > 0.96 || area < 16) continue;
      const key = `${Math.round(cx / pitchedStep)},${Math.round(cz / pitchedStep)}`;
      if (chimneyCells.has(key)) continue;
      if (rand() > (lite ? 0.26 : 0.44)) continue;
      chimneyCells.add(key);

      const yaw = Math.atan2(_normal.x, _normal.z);
      const s = 0.85 + rand() * 0.32;
      _pos.set(cx, cy - 0.12, cz);
      _euler.set(0, yaw, 0);
      _quat.setFromEuler(_euler);
      _scale.set(s, 0.9 + rand() * 0.35, s);
      const mat = new THREE.Matrix4().compose(_pos, _quat, _scale);
      chimneyMatrices.push(mat);
    } else if (style === 1) {
      // Flat roof facet -> HVAC unit or skylight
      if (_normal.y < 0.9 || area < 20) continue;
      const key = `${Math.round(cx / flatStep)},${Math.round(cz / flatStep)}`;
      if (flatCells.has(key)) continue;
      if (rand() > (lite ? 0.32 : 0.52)) continue;
      flatCells.add(key);

      const yaw = Math.atan2(_e1.x, _e1.z);
      _pos.set(cx, cy - 0.04, cz);
      _euler.set(0, yaw, 0);
      _quat.setFromEuler(_euler);

      if (rand() < 0.3) {
        const s = 0.9 + rand() * 0.55;
        _scale.set(s, 0.8 + rand() * 0.3, s * (0.9 + rand() * 0.4));
        skylightMatrices.push(new THREE.Matrix4().compose(_pos, _quat, _scale));
      } else {
        const s = 0.8 + rand() * 0.45;
        _scale.set(s, 0.85 + rand() * 0.35, s);
        hvacMatrices.push(new THREE.Matrix4().compose(_pos, _quat, _scale));
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'freiburg-rooftops';

  if (chimneyMatrices.length > 0) {
    const geom = buildChimneyGeom();
    const mat = new THREE.MeshStandardMaterial({
      color: '#9c4c3b',
      roughness: 0.88,
      metalness: 0.04,
    });
    const inst = new THREE.InstancedMesh(geom, mat, chimneyMatrices.length);
    inst.castShadow = !lite;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    for (let i = 0; i < chimneyMatrices.length; i++) {
      inst.setMatrixAt(i, chimneyMatrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  if (hvacMatrices.length > 0) {
    const geom = buildHvacGeom();
    const mat = new THREE.MeshStandardMaterial({
      color: '#9ca4ab',
      roughness: 0.55,
      metalness: 0.42,
    });
    const inst = new THREE.InstancedMesh(geom, mat, hvacMatrices.length);
    inst.castShadow = !lite;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    for (let i = 0; i < hvacMatrices.length; i++) {
      inst.setMatrixAt(i, hvacMatrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  if (skylightMatrices.length > 0) {
    const geom = new THREE.CylinderGeometry(1.1, 1.5, 0.55, 4);
    geom.rotateY(Math.PI * 0.25);
    geom.translate(0, 0.27, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: '#5a788c',
      roughness: 0.18,
      metalness: 0.72,
    });
    const inst = new THREE.InstancedMesh(geom, mat, skylightMatrices.length);
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    for (let i = 0; i < skylightMatrices.length; i++) {
      inst.setMatrixAt(i, skylightMatrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  if (group.children.length > 0) {
    scene.add(group);
  }
}
