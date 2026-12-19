import * as THREE from 'three';
import { dressTerrainMaterial, uniforms } from '../atmosphere/atmosphere';
import { paintStreetDetail } from '../simulation/details';
import type { CityArea, CityData, CityLine, TerrainGrid, TerrainSampler } from '../types/city';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleGrid(
  heights: Float32Array,
  nx: number,
  nz: number,
  x0: number,
  z0: number,
  step: number,
  x: number,
  z: number
): number {
  if (nx <= 0 || nz <= 0 || heights.length === 0) return 0;
  if (nx === 1 || nz === 1) return heights[0];

  const fx = clamp((x - x0) / step, 0, nx - 1);
  const fz = clamp((z - z0) / step, 0, nz - 1);

  const ix0 = Math.min(nx - 2, Math.floor(fx));
  const iz0 = Math.min(nz - 2, Math.floor(fz));
  const tx = fx - ix0;
  const tz = fz - iz0;

  const row0 = iz0 * nx;
  const row1 = (iz0 + 1) * nx;

  const h00 = heights[row0 + ix0];
  const h10 = heights[row0 + ix0 + 1];
  const h01 = heights[row1 + ix0];
  const h11 = heights[row1 + ix0 + 1];

  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * tz;
}

export function createTerrainSampler(grid: TerrainGrid): TerrainSampler {
  const innerW = grid.innerX1 - grid.innerX0;
  const innerD = grid.innerZ1 - grid.innerZ0;
  const blendMargin = Math.min(240, Math.min(innerW, innerD) * 0.12);

  return (x: number, z: number): number => {
    const outerH = sampleGrid(
      grid.outerHeights,
      grid.outerNx,
      grid.outerNz,
      grid.outerX0,
      grid.outerZ0,
      grid.outerStep,
      x,
      z
    );

    const edgeDist = Math.min(
      x - grid.innerX0,
      grid.innerX1 - x,
      z - grid.innerZ0,
      grid.innerZ1 - z
    );

    if (edgeDist <= 0) {
      return outerH;
    }

    const innerH = sampleGrid(
      grid.innerHeights,
      grid.innerNx,
      grid.innerNz,
      grid.innerX0,
      grid.innerZ0,
      grid.innerStep,
      x,
      z
    );

    if (edgeDist >= blendMargin) {
      return innerH;
    }

    const alpha = smoothstep(0, blendMargin, edgeDist);
    return outerH + (innerH - outerH) * alpha;
  };
}

function traceArea(ctx: CanvasRenderingContext2D, area: CityArea): void {
  ctx.beginPath();
  for (const ring of area.r) {
    if (ring.length < 3) continue;
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) {
      ctx.lineTo(ring[i][0], ring[i][1]);
    }
    ctx.closePath();
  }
}

function traceLine(ctx: CanvasRenderingContext2D, line: CityLine): void {
  const pts = line.p;
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
}

function strokeLineList(
  ctx: CanvasRenderingContext2D,
  lines: CityLine[],
  color: string,
  widthFn: (line: CityLine) => number
): void {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const line of lines) {
    if (line.p.length < 2) continue;
    ctx.lineWidth = widthFn(line);
    traceLine(ctx, line);
    ctx.stroke();
  }
}

function paintVineyardRows(
  ctx: CanvasRenderingContext2D,
  vineyards: CityArea[],
  rand: () => number
): void {
  for (const area of vineyards) {
    const outer = area.r[0];
    if (!outer || outer.length < 3) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of outer) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    ctx.save();
    traceArea(ctx, area);
    ctx.clip('evenodd');

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const radius = Math.hypot(maxX - minX, maxZ - minZ) * 0.6;
    const angle = (rand() - 0.5) * 0.9 + 0.35;

    ctx.translate(cx, cz);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(84, 108, 48, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let y = -radius; y <= radius; y += 5.5) {
      ctx.moveTo(-radius, y);
      ctx.lineTo(radius, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function paintGround(
  canvas: HTMLCanvasElement,
  city: CityData,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  rand: () => number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = canvas.width;
  const spanX = x1 - x0;
  const spanZ = z1 - z0;
  const mPerPx = spanX / size;

  // Warm beige-cream Freiburg sandstone/gravel base
  ctx.fillStyle = '#dcd5c5';
  ctx.fillRect(0, 0, size, size);

  // Subtle mineral paper grain in pixel space
  const grainCount = Math.round(size * 3.5);
  for (let i = 0; i < grainCount; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const r = 0.8 + rand() * 2.2;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 252, 244, 0.14)' : 'rgba(128, 114, 92, 0.08)';
    ctx.fillRect(gx, gy, r, r);
  }

  ctx.save();
  ctx.scale(size / spanX, size / spanZ);
  ctx.translate(-x0, -z0);

  const byKind = {
    wood: [] as CityArea[],
    green: [] as CityArea[],
    vineyard: [] as CityArea[],
    plaza: [] as CityArea[],
    pitch: [] as CityArea[],
    water: [] as CityArea[],
  };
  for (const area of city.areas) {
    byKind[area.k]?.push(area);
  }

  const fillAreas = (list: CityArea[], fill: string, stroke?: string, strokeWidth = 1.5) => {
    if (list.length === 0) return;
    ctx.fillStyle = fill;
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = 'round';
    }
    for (const area of list) {
      traceArea(ctx, area);
      ctx.fill('evenodd');
      if (stroke) ctx.stroke();
    }
  };

  // Landuse layers
  fillAreas(byKind.green, '#8ca46e');
  fillAreas(byKind.wood, '#3d5636');
  fillAreas(byKind.vineyard, '#9ca966');
  paintVineyardRows(ctx, byKind.vineyard, rand);
  fillAreas(byKind.plaza, '#d3cab7', '#c2b7a2', 1.2);
  fillAreas(byKind.pitch, '#b96b48', '#d8cab4', 1.5);

  // Subtle park & forest canopy mottling inside green/wood polygons
  if (byKind.wood.length > 0) {
    ctx.fillStyle = 'rgba(28, 43, 24, 0.18)';
    for (const wood of byKind.wood) {
      const ring = wood.r[0];
      if (!ring || ring.length < 3) continue;
      for (let i = 0; i < ring.length; i += 3) {
        const [px, pz] = ring[i];
        ctx.beginPath();
        ctx.arc(px + (rand() - 0.5) * 14, pz + (rand() - 0.5) * 14, 7 + rand() * 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Group lines into non-bridge and bridge layers
  const nonBridge = {
    water: [] as CityLine[],
    baechle: [] as CityLine[],
    walk: [] as CityLine[],
    cycle: [] as CityLine[],
    road: [] as CityLine[],
    rail: [] as CityLine[],
    tram: [] as CityLine[],
  };
  const bridges = {
    walk: [] as CityLine[],
    cycle: [] as CityLine[],
    road: [] as CityLine[],
    rail: [] as CityLine[],
    tram: [] as CityLine[],
  };

  for (const line of city.lines) {
    if (line.b === 1) {
      if (line.k === 'walk' || line.k === 'path') bridges.walk.push(line);
      else if (line.k === 'cycle') bridges.cycle.push(line);
      else if (line.k === 'road') bridges.road.push(line);
      else if (line.k === 'rail') bridges.rail.push(line);
      else if (line.k === 'tram') bridges.tram.push(line);
    } else {
      if (line.k === 'water') nonBridge.water.push(line);
      else if (line.k === 'baechle') nonBridge.baechle.push(line);
      else if (line.k === 'walk' || line.k === 'path') nonBridge.walk.push(line);
      else if (line.k === 'cycle') nonBridge.cycle.push(line);
      else if (line.k === 'road') nonBridge.road.push(line);
      else if (line.k === 'rail') nonBridge.rail.push(line);
      else if (line.k === 'tram') nonBridge.tram.push(line);
    }
  }

  // Rivers & water bodies (Dreisam, Gewerbekanal, Seepark)
  fillAreas(byKind.water, '#4e8797', '#7b8b7f', Math.max(3.5, mPerPx * 2.2));
  strokeLineList(ctx, nonBridge.water, '#7a8a7e', (l) => Math.max(l.w + 3.2, mPerPx * 2.8));
  strokeLineList(ctx, nonBridge.water, '#4d8798', (l) => Math.max(l.w, mPerPx * 1.9));

  // Paved walkways & pedestrian alleys
  strokeLineList(ctx, nonBridge.walk, '#ccc2af', (l) => Math.max(l.w, mPerPx * 1.2));

  // Freiburg Bächle channels: subtle warm cobblestone/pavement strip (3D stone curb & water sit above)
  strokeLineList(ctx, nonBridge.baechle, '#b2a999', () => 1.4);

  // Terracotta-accented cycle paths
  strokeLineList(ctx, nonBridge.cycle, '#ccbfaa', (l) => Math.max(l.w + 1.0, mPerPx * 1.6));
  strokeLineList(ctx, nonBridge.cycle, '#b95c44', (l) => Math.max(l.w, mPerPx * 1.15));

  // Asphalt roads with light limestone curbstones
  strokeLineList(ctx, nonBridge.road, '#cac1ae', (l) => Math.max(l.w + 1.8, mPerPx * 2.1));
  strokeLineList(ctx, nonBridge.road, '#575450', (l) => Math.max(l.w, mPerPx * 1.4));

  // Rail ballast + steel rails
  strokeLineList(ctx, nonBridge.rail, '#8d8578', (l) => Math.max(l.w + 2.2, mPerPx * 2.1));
  strokeLineList(ctx, nonBridge.rail, '#454340', (l) => Math.max(l.w * 0.55, mPerPx * 1.05));

  // VAG tramway tracks
  strokeLineList(ctx, nonBridge.tram, '#6b6760', (l) => Math.max(l.w + 0.8, mPerPx * 1.5));
  strokeLineList(ctx, nonBridge.tram, '#9d978c', (l) => Math.max(l.w * 0.45, mPerPx * 0.85));

  // Bridges drawn above rivers and Bächle
  strokeLineList(ctx, bridges.walk, '#b5ab98', (l) => Math.max(l.w + 1.6, mPerPx * 2.0));
  strokeLineList(ctx, bridges.walk, '#d6cebd', (l) => Math.max(l.w, mPerPx * 1.4));
  strokeLineList(ctx, bridges.cycle, '#c3b8a3', (l) => Math.max(l.w + 1.4, mPerPx * 1.8));
  strokeLineList(ctx, bridges.cycle, '#b95c44', (l) => Math.max(l.w, mPerPx * 1.2));
  strokeLineList(ctx, bridges.road, '#cec5b2', (l) => Math.max(l.w + 2.4, mPerPx * 2.5));
  strokeLineList(ctx, bridges.road, '#615e59', (l) => Math.max(l.w, mPerPx * 1.6));
  strokeLineList(ctx, bridges.rail, '#968f82', (l) => Math.max(l.w + 2.4, mPerPx * 2.3));
  strokeLineList(ctx, bridges.rail, '#494744', (l) => Math.max(l.w * 0.55, mPerPx * 1.1));
  strokeLineList(ctx, bridges.tram, '#706c65', (l) => Math.max(l.w + 1.0, mPerPx * 1.6));

  // Sibling simulation street details (crosswalks, tram sleepers, plaza pavers)
  ctx.save();
  paintStreetDetail(ctx, city, rand);
  ctx.restore();

  ctx.restore();
}

function paintWaterMask(
  canvas: HTMLCanvasElement,
  city: CityData,
  x0: number,
  x1: number,
  z0: number,
  z1: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = canvas.width;
  const spanX = x1 - x0;
  const spanZ = z1 - z0;
  const mPerPx = spanX / size;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.scale(size / spanX, size / spanZ);
  ctx.translate(-x0, -z0);

  // Water polygons (#404040)
  ctx.fillStyle = '#404040';
  for (const area of city.areas) {
    if (area.k !== 'water') continue;
    traceArea(ctx, area);
    ctx.fill('evenodd');
  }

  // Water lines (#404040)
  const waterLines: CityLine[] = [];
  const bridgeLines: CityLine[] = [];

  for (const line of city.lines) {
    if (line.b === 1 && line.k !== 'water' && line.k !== 'baechle') {
      bridgeLines.push(line);
    } else if (line.k === 'water') {
      waterLines.push(line);
    }
  }

  strokeLineList(ctx, waterLines, '#404040', (l) => Math.max(l.w, mPerPx * 1.9));

  // Bridges mask back to #ffffff so dry deck passes cleanly over rivers
  strokeLineList(ctx, bridgeLines, '#ffffff', (l) => Math.max(l.w + 1.4, mPerPx * 2.1));

  ctx.restore();
}

function createLampSprite(): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 64;
  sprite.height = 64;
  const sctx = sprite.getContext('2d');
  if (sctx) {
    const grad = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 206, 122, 0.78)');
    grad.addColorStop(0.28, 'rgba(255, 162, 68, 0.42)');
    grad.addColorStop(0.65, 'rgba(240, 120, 32, 0.12)');
    grad.addColorStop(1, 'rgba(240, 100, 20, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 64, 64);
  }
  return sprite;
}

function paintLamps(
  canvas: HTMLCanvasElement,
  city: CityData,
  heightAt: TerrainSampler,
  x0: number,
  x1: number,
  z0: number,
  z1: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = canvas.width;
  const spanX = x1 - x0;
  const spanZ = z1 - z0;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const sprite = createLampSprite();
  ctx.save();
  ctx.scale(size / spanX, size / spanZ);
  ctx.translate(-x0, -z0);
  ctx.globalCompositeOperation = 'lighter';

  const stampLamp = (lx: number, lz: number, radius: number) => {
    if (heightAt(lx, lz) > 312) return;
    ctx.drawImage(sprite, lx - radius, lz - radius, radius * 2, radius * 2);
  };

  // Streetlamps spaced every ~26 m along urban roads and Old Town pedestrian walkways (skip forest paths & mountain slopes)
  const stepDist = 26;
  for (const line of city.lines) {
    if (line.p.length < 2) continue;
    const isRoad = line.k === 'road';
    const isWalk = line.k === 'walk';
    if (!isRoad && !isWalk) continue;

    // Limit walkway lamps strictly to the flat Old Town & inner neighborhoods
    if (isWalk) {
      const [sx, sz] = line.p[0];
      if (Math.hypot(sx, sz) > 1100 || heightAt(sx, sz) > 305) continue;
    }

    const radius = isRoad ? clamp(line.w * 1.35, 11, 18) : 9.5;
    let carry = 0;

    for (let i = 0; i < line.p.length - 1; i++) {
      const [ax, az] = line.p[i];
      const [bx, bz] = line.p[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-3) continue;

      let dist = carry;
      while (dist <= segLen) {
        const t = dist / segLen;
        stampLamp(ax + dx * t, az + dz * t, radius);
        dist += stepDist;
      }
      carry = dist - segLen;
    }
  }

  // Plaza perimeter & center ambient lamps
  for (const area of city.areas) {
    if (area.k !== 'plaza') continue;
    const ring = area.r[0];
    if (!ring || ring.length < 3) continue;
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < ring.length; i++) {
      sumX += ring[i][0];
      sumZ += ring[i][1];
      if (i % 2 === 0) {
        stampLamp(ring[i][0], ring[i][1], 14);
      }
    }
    stampLamp(sumX / ring.length, sumZ / ring.length, 20);
  }

  ctx.restore();
}

function buildGridGeometry(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  segX: number,
  segZ: number,
  heightFn: (x: number, z: number) => number,
  colorFn?: (x: number, y: number, z: number, out: THREE.Color) => void
): THREE.BufferGeometry {
  const cols = segX + 1;
  const rows = segZ + 1;
  const count = cols * rows;

  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = colorFn ? new Float32Array(count * 3) : null;
  const tmpColor = new THREE.Color();

  const spanX = x1 - x0;
  const spanZ = z1 - z0;

  let vIdx = 0;
  for (let iz = 0; iz < rows; iz++) {
    const vCanvas = iz / segZ;
    const z = z0 + vCanvas * spanZ;
    const uvY = 1 - vCanvas;

    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segX;
      const x = x0 + u * spanX;
      const y = heightFn(x, z);

      const p3 = vIdx * 3;
      positions[p3] = x;
      positions[p3 + 1] = y;
      positions[p3 + 2] = z;

      const u2 = vIdx * 2;
      uvs[u2] = u;
      uvs[u2 + 1] = uvY;

      if (colors && colorFn) {
        colorFn(x, y, z, tmpColor);
        colors[p3] = tmpColor.r;
        colors[p3 + 1] = tmpColor.g;
        colors[p3 + 2] = tmpColor.b;
      }

      vIdx++;
    }
  }

  const indexCount = segX * segZ * 6;
  const indices =
    count > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  let ptr = 0;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;

      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;

      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function estimateValleyFloor(heights: Float32Array): number {
  if (heights.length === 0) return 265;
  const stride = Math.max(1, Math.floor(heights.length / 2000));
  const sample: number[] = [];
  for (let i = 0; i < heights.length; i += stride) {
    sample.push(heights[i]);
  }
  sample.sort((a, b) => a - b);
  return sample[Math.floor(sample.length * 0.12)] ?? 265;
}

function resamplePolyline(
  pts: [number, number][],
  maxSegLen = 8
): [number, number][] {
  if (pts.length < 2) return [];
  const out: [number, number][] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const steps = Math.max(1, Math.ceil(len / maxSegLen));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([ax + dx * t, az + dz * t]);
    }
  }
  return out.length >= 2 ? out : [];
}

function buildMergedRibbonGeometry(
  polylines: [number, number][][],
  width: number,
  yOffset: number,
  heightAt: TerrainSampler
): THREE.BufferGeometry | null {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const pts of polylines) {
    if (pts.length < 2) continue;
    totalVerts += pts.length * 2;
    totalIndices += (pts.length - 1) * 6;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const halfW = width * 0.5;
  const positions = new Float32Array(totalVerts * 3);
  const indices =
    totalVerts > 65535
      ? new Uint32Array(totalIndices)
      : new Uint16Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;

  for (const pts of polylines) {
    const n = pts.length;
    if (n < 2) continue;
    const baseVert = vCursor;

    for (let i = 0; i < n; i++) {
      const [x, z] = pts[i];
      let tx = 0;
      let tz = 0;

      if (i > 0) {
        const dx = x - pts[i - 1][0];
        const dz = z - pts[i - 1][1];
        const len = Math.hypot(dx, dz);
        if (len > 1e-6) {
          tx += dx / len;
          tz += dz / len;
        }
      }
      if (i < n - 1) {
        const dx = pts[i + 1][0] - x;
        const dz = pts[i + 1][1] - z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-6) {
          tx += dx / len;
          tz += dz / len;
        }
      }

      let tLen = Math.hypot(tx, tz);
      if (tLen < 1e-6 && i < n - 1) {
        tx = pts[i + 1][0] - x;
        tz = pts[i + 1][1] - z;
        tLen = Math.hypot(tx, tz);
      }
      if (tLen > 1e-6) {
        tx /= tLen;
        tz /= tLen;
      } else {
        tx = 1;
        tz = 0;
      }

      // Perpendicular in XZ plane; L = p - halfW * n, R = p + halfW * n gives +Y normals
      const nx = -tz;
      const nz = tx;
      const y = heightAt(x, z) + yOffset;

      const pL = vCursor * 3;
      positions[pL] = x - halfW * nx;
      positions[pL + 1] = y;
      positions[pL + 2] = z - halfW * nz;

      const pR = (vCursor + 1) * 3;
      positions[pR] = x + halfW * nx;
      positions[pR + 1] = y;
      positions[pR + 2] = z + halfW * nz;

      vCursor += 2;
    }

    for (let i = 0; i < n - 1; i++) {
      const l0 = baseVert + i * 2;
      const r0 = l0 + 1;
      const l1 = l0 + 2;
      const r1 = l0 + 3;

      indices[iCursor++] = l0;
      indices[iCursor++] = r0;
      indices[iCursor++] = l1;

      indices[iCursor++] = r0;
      indices[iCursor++] = r1;
      indices[iCursor++] = l1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildBaechleMeshes(
  lines: CityLine[],
  heightAt: TerrainSampler
): THREE.Group {
  const baechleGroup = new THREE.Group();
  baechleGroup.name = 'baechle-channels';

  const polylines: [number, number][][] = [];
  for (const line of lines) {
    if (line.k !== 'baechle' || line.b === 1 || line.p.length < 2) continue;
    const sampled = resamplePolyline(line.p, 8);
    if (sampled.length >= 2) {
      polylines.push(sampled);
    }
  }

  if (polylines.length === 0) return baechleGroup;

  const curbGeo = buildMergedRibbonGeometry(polylines, 1.15, 0.035, heightAt);
  if (curbGeo) {
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#aba292',
      roughness: 0.88,
    });
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.name = 'baechle-curbs';
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = false;
    baechleGroup.add(curbMesh);
  }

  const waterGeo = buildMergedRibbonGeometry(polylines, 0.42, 0.065, heightAt);
  if (waterGeo) {
    const waterMat = new THREE.MeshStandardMaterial({
      color: '#2297b2',
      roughness: 0.16,
      metalness: 0.18,
      emissive: '#35e4f5',
      emissiveIntensity: 0.08,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.name = 'baechle-water';
    waterMesh.receiveShadow = true;
    waterMesh.castShadow = false;
    waterMesh.onBeforeRender = () => {
      waterMat.emissiveIntensity = 0.08 + uniforms.baechleGlow.value * 1.45;
    };
    baechleGroup.add(waterMesh);
  }

  return baechleGroup;
}

export function buildTerrainScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  grid: TerrainGrid,
  city: CityData,
  heightAt: TerrainSampler,
  lite: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'terrain';

  const rand = mulberry32(479959);
  const texSize = lite ? 2048 : Math.min(4096, renderer.capabilities.maxTextureSize);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const ix0 = grid.innerX0;
  const ix1 = grid.innerX1;
  const iz0 = grid.innerZ0;
  const iz1 = grid.innerZ1;

  // 1. Offscreen Ground, WaterMask & Streetlamp Glow Canvases
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = texSize;
  groundCanvas.height = texSize;
  paintGround(groundCanvas, city, ix0, ix1, iz0, iz1, rand);

  const groundTex = new THREE.CanvasTexture(groundCanvas);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = anisotropy;
  groundTex.wrapS = THREE.ClampToEdgeWrapping;
  groundTex.wrapT = THREE.ClampToEdgeWrapping;

  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = texSize;
  waterCanvas.height = texSize;
  paintWaterMask(waterCanvas, city, ix0, ix1, iz0, iz1);

  const waterMaskTex = new THREE.CanvasTexture(waterCanvas);
  waterMaskTex.colorSpace = THREE.NoColorSpace;
  waterMaskTex.anisotropy = anisotropy;
  waterMaskTex.wrapS = THREE.ClampToEdgeWrapping;
  waterMaskTex.wrapT = THREE.ClampToEdgeWrapping;

  const lampCanvas = document.createElement('canvas');
  lampCanvas.width = texSize;
  lampCanvas.height = texSize;
  paintLamps(lampCanvas, city, heightAt, ix0, ix1, iz0, iz1);

  const lampGlowTex = new THREE.CanvasTexture(lampCanvas);
  lampGlowTex.colorSpace = THREE.SRGBColorSpace;
  lampGlowTex.wrapS = THREE.ClampToEdgeWrapping;
  lampGlowTex.wrapT = THREE.ClampToEdgeWrapping;

  // 2. Inner Urban Mesh (~15 m grid segments on desktop, ~24 m on lite)
  const innerSegStep = lite ? 24 : 15;
  const innerSegX = Math.max(64, Math.round((ix1 - ix0) / innerSegStep));
  const innerSegZ = Math.max(64, Math.round((iz1 - iz0) / innerSegStep));

  const innerGeo = buildGridGeometry(ix0, ix1, iz0, iz1, innerSegX, innerSegZ, heightAt);
  const innerMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  dressTerrainMaterial(innerMat, waterMaskTex, lampGlowTex);

  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.name = 'terrain-inner';
  innerMesh.receiveShadow = true;
  innerMesh.castShadow = false;
  group.add(innerMesh);

  group.add(buildBaechleMeshes(city.lines, heightAt));

  // 3. Outer Black Forest Mountain Skirt (~60 m step, lowered slightly under inner overlap)
  const valleyFloorY = estimateValleyFloor(grid.innerHeights);
  const ox0 = grid.outerX0;
  const ox1 = grid.outerX1;
  const oz0 = grid.outerZ0;
  const oz1 = grid.outerZ1;
  const outerSegStep = lite ? 96 : 60;
  const outerSegX = Math.max(64, Math.round((ox1 - ox0) / outerSegStep));
  const outerSegZ = Math.max(64, Math.round((oz1 - oz0) / outerSegStep));

  const cValley = new THREE.Color('#c2c1a6');
  const cMidSlope = new THREE.Color('#5a734a');
  const cForest = new THREE.Color('#32482d');
  const cPeak = new THREE.Color('#273823');

  const outerGeo = buildGridGeometry(
    ox0,
    ox1,
    oz0,
    oz1,
    outerSegX,
    outerSegZ,
    (x, z) => {
      const h = heightAt(x, z);
      const overlap = Math.min(x - ix0, ix1 - x, z - iz0, iz1 - z);
      return overlap > 0 ? h - Math.min(3.5, overlap * 0.05) : h;
    },
    (x, y, z, out) => {
      const relH = Math.max(0, y - valleyFloorY);
      const tLow = smoothstep(0, 75, relH);
      const tHigh = smoothstep(75, 420, relH);
      const tPeak = smoothstep(420, 950, relH);
      const hash = Math.sin(x * 0.013 + z * 0.017) * 0.035;

      out.copy(cValley).lerp(cMidSlope, tLow).lerp(cForest, tHigh).lerp(cPeak, tPeak);
      out.offsetHSL(0, 0, hash);
    }
  );

  const outerMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });

  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.name = 'terrain-outer-schwarzwald';
  outerMesh.receiveShadow = true;
  outerMesh.castShadow = false;
  group.add(outerMesh);

  // 4. Distant 40 km Rhine Meadow Apron
  const apronGeo = new THREE.PlaneGeometry(40000, 40000, 1, 1);
  apronGeo.rotateX(-Math.PI / 2);
  const apronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#aeb694'),
    roughness: 0.98,
    metalness: 0.0,
  });

  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.name = 'terrain-meadow-apron';
  apronMesh.position.y = valleyFloorY - 2.0;
  apronMesh.receiveShadow = false;
  apronMesh.castShadow = false;
  group.add(apronMesh);

  scene.add(group);
  return group;
}
