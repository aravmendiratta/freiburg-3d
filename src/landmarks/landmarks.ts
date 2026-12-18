import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TerrainSampler } from '../types/city';

export const LANDMARK_COLORS: Record<number, [string, string, string]> = {
  1: ['#b86e54', '#5c6b5e', '#756f68'], // Freiburg Minster
  2: ['#8f3428', '#b5563b', '#8f3428'], // Historisches Kaufhaus
  3: ['#d4c4a8', '#a44b36', '#7a756f'], // Martinstor
  4: ['#d9cbb5', '#9d4632', '#7a756f'], // Schwabentor
  5: ['#9b7048', '#8c949c', '#8c949c'], // Schlossbergturm
  6: ['#3c6e91', '#3c6e91', '#4f5a63'], // Wiwilíbrücke
  7: ['#2c3b47', '#3f5261', '#2c3b47'], // UB Freiburg
  8: ['#c79e7c', '#697268', '#756f68'], // Herz-Jesu-Kirche
};

interface NightMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  maxEmissive: number;
  startNight: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();

/**
 * Collects procedural BufferGeometries grouped by material and merges each
 * material bucket into a single static draw call per landmark.
 */
class LandmarkBuilder {
  private readonly buckets = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  private readonly origin = new THREE.Vector3();
  private readonly rotMatrix = new THREE.Matrix4();
  private readonly localMatrix = new THREE.Matrix4();
  private readonly worldMatrix = new THREE.Matrix4();

  setTransform(x: number, y: number, z: number, rotY = 0): void {
    this.origin.set(x, y, z);
    this.rotMatrix.makeRotationY(rotY);
    this.rotMatrix.setPosition(this.origin);
  }

  private push(mat: THREE.MeshStandardMaterial, raw: THREE.BufferGeometry, local: THREE.Matrix4): void {
    const geom = raw.index !== null ? raw.toNonIndexed() : raw;
    if (geom !== raw) {
      raw.dispose();
    }
    if (geom.hasAttribute('uv')) {
      geom.deleteAttribute('uv');
    }
    if (!geom.hasAttribute('normal')) {
      geom.computeVertexNormals();
    }
    this.worldMatrix.multiplyMatrices(this.rotMatrix, local);
    geom.applyMatrix4(this.worldMatrix);

    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(geom);
  }

  box(
    mat: THREE.MeshStandardMaterial,
    w: number,
    h: number,
    d: number,
    x: number,
    yCenter: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const g = new THREE.BoxGeometry(w, h, d);
    _euler.set(rx, ry, rz);
    _quat.setFromEuler(_euler);
    _v0.set(x, yCenter, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  boxBase(
    mat: THREE.MeshStandardMaterial,
    w: number,
    h: number,
    d: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    this.box(mat, w, h, d, x, yBottom + h * 0.5, z, 0, ry, 0);
  }

  cylBase(
    mat: THREE.MeshStandardMaterial,
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    _euler.set(0, ry, 0);
    _quat.setFromEuler(_euler);
    _v0.set(x, yBottom + h * 0.5, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  coneBase(
    mat: THREE.MeshStandardMaterial,
    r: number,
    h: number,
    segs: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const g = new THREE.ConeGeometry(r, h, segs);
    _euler.set(0, ry, 0);
    _quat.setFromEuler(_euler);
    _v0.set(x, yBottom + h * 0.5, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  ringBand(
    mat: THREE.MeshStandardMaterial,
    rOuter: number,
    rInner: number,
    h: number,
    segs: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, rOuter, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, rInner, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: false,
      curveSegments: segs,
    });
    g.rotateX(-Math.PI / 2);
    if (ry !== 0) g.rotateY(ry);
    _quat.identity();
    _v0.set(x, yBottom, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  strut(
    mat: THREE.MeshStandardMaterial,
    radius: number,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    segs = 6,
  ): void {
    _v0.set(x0, y0, z0);
    _v1.set(x1, y1, z1);
    _dir.subVectors(_v1, _v0);
    const len = _dir.length();
    if (len < 1e-4) return;
    _dir.divideScalar(len);
    _mid.addVectors(_v0, _v1).multiplyScalar(0.5);
    _quat.setFromUnitVectors(UP, _dir);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_mid, _quat, _scale);
    const g = new THREE.CylinderGeometry(radius, radius, len, segs);
    this.push(mat, g, this.localMatrix);
  }

  gablePrism(
    mat: THREE.MeshStandardMaterial,
    width: number,
    height: number,
    depth: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const hw = width * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(0, height);
    shape.closePath();

    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth * 0.5);
    _euler.set(0, ry, 0);
    _quat.setFromEuler(_euler);
    _v0.set(x, yBottom, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  archWall(
    mat: THREE.MeshStandardMaterial,
    width: number,
    height: number,
    depth: number,
    archW: number,
    archH: number,
    pointed: boolean,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const hw = width * 0.5;
    const haw = Math.min(archW * 0.5, hw - 0.35);
    const springY = Math.max(0.5, archH - haw * (pointed ? 1.3 : 1.0));

    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(-haw, 0);
    shape.lineTo(-haw, springY);
    if (pointed) {
      shape.quadraticCurveTo(-haw * 0.72, archH * 0.92, 0, archH);
      shape.quadraticCurveTo(haw * 0.72, archH * 0.92, haw, springY);
    } else {
      shape.absarc(0, springY, haw, Math.PI, 0, true);
    }
    shape.lineTo(haw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, height);
    shape.lineTo(-hw, height);
    shape.closePath();

    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 10,
    });
    g.translate(0, 0, -depth * 0.5);
    _euler.set(0, ry, 0);
    _quat.setFromEuler(_euler);
    _v0.set(x, yBottom, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  steppedGable(
    mat: THREE.MeshStandardMaterial,
    width: number,
    peakHeight: number,
    thickness: number,
    steps: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const stepH = peakHeight / steps;
    for (let i = 0; i < steps; i++) {
      const frac = 1 - i / steps;
      const w = Math.max(1.2, width * frac);
      this.box(
        mat,
        w,
        stepH + 0.08,
        thickness,
        x,
        yBottom + i * stepH + stepH * 0.5,
        z,
        0,
        ry,
        0,
      );
    }
  }

  discFace(
    mat: THREE.MeshStandardMaterial,
    radius: number,
    thickness: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const g = new THREE.CylinderGeometry(radius, radius, thickness, segs);
    g.rotateX(Math.PI / 2);
    _euler.set(rx, ry, rz);
    _quat.setFromEuler(_euler);
    _v0.set(x, y, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  slantedPrism(
    mat: THREE.MeshStandardMaterial,
    pts2d: [number, number][],
    height: number,
    x: number,
    yBottom: number,
    z: number,
    ry = 0,
  ): void {
    const shape = new THREE.Shape();
    shape.moveTo(pts2d[0][0], pts2d[0][1]);
    for (let i = 1; i < pts2d.length; i++) {
      shape.lineTo(pts2d[i][0], pts2d[i][1]);
    }
    shape.closePath();

    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    _euler.set(0, ry, 0);
    _quat.setFromEuler(_euler);
    _v0.set(x, yBottom, z);
    _scale.set(1, 1, 1);
    this.localMatrix.compose(_v0, _quat, _scale);
    this.push(mat, g, this.localMatrix);
  }

  flushToGroup(target: THREE.Group): void {
    for (const [mat, parts] of this.buckets.entries()) {
      if (parts.length === 0) continue;
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) {
        parts[i].dispose();
      }
      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        target.add(mesh);
      }
    }
    this.buckets.clear();
  }
}

function makeMat(
  materials: THREE.MeshStandardMaterial[],
  nightList: NightMaterialEntry[],
  opts: {
    color: string;
    roughness?: number;
    metalness?: number;
    emissive?: string;
    maxEmissive?: number;
    startNight?: number;
  },
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    roughness: opts.roughness ?? 0.82,
    metalness: opts.metalness ?? 0.05,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  materials.push(mat);
  if (opts.emissive && opts.maxEmissive && opts.maxEmissive > 0) {
    nightList.push({
      mat,
      maxEmissive: opts.maxEmissive,
      startNight: opts.startNight ?? 0.05,
    });
  }
  return mat;
}

export function buildLandmarks(
  scene: THREE.Scene,
  heightAt: TerrainSampler,
): { update(night: number): void; materials: THREE.MeshStandardMaterial[] } {
  const materials: THREE.MeshStandardMaterial[] = [];
  const nightEntries: NightMaterialEntry[] = [];
  const group = new THREE.Group();
  group.name = 'freiburg-landmarks';
  scene.add(group);

  // Materials derived from LANDMARK_COLORS[1..8]
  const minsterWall = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[1][0],
    roughness: 0.86,
    emissive: '#ff9c4c',
    maxEmissive: 0.42,
  });
  const minsterTrim = makeMat(materials, nightEntries, {
    color: '#cc896a',
    roughness: 0.78,
    emissive: '#ffb866',
    maxEmissive: 0.56,
  });
  const minsterRoof = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[1][1],
    roughness: 0.65,
    metalness: 0.14,
  });
  const minsterRecess = makeMat(materials, nightEntries, {
    color: '#2e2420',
    roughness: 0.94,
  });

  const kaufhausWall = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[2][0],
    roughness: 0.8,
    emissive: '#ff7d47',
    maxEmissive: 0.36,
  });
  const kaufhausRoof = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[2][1],
    roughness: 0.56,
  });
  const kaufhausStone = makeMat(materials, nightEntries, {
    color: '#d8c9b0',
    roughness: 0.78,
    emissive: '#ffbe73',
    maxEmissive: 0.34,
  });
  const kaufhausGreen = makeMat(materials, nightEntries, {
    color: '#436b4a',
    roughness: 0.52,
  });

  const martinstorWall = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[3][0],
    roughness: 0.84,
    emissive: '#ffb266',
    maxEmissive: 0.32,
  });
  const martinstorRoof = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[3][1],
    roughness: 0.62,
  });

  const schwabentorWall = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[4][0],
    roughness: 0.84,
    emissive: '#ffb266',
    maxEmissive: 0.32,
  });
  const schwabentorRoof = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[4][1],
    roughness: 0.62,
  });

  const gateBaseStone = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[3][2],
    roughness: 0.88,
  });
  const copperRoof = makeMat(materials, nightEntries, {
    color: '#5a786b',
    roughness: 0.52,
    metalness: 0.28,
  });

  const timber = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[5][0],
    roughness: 0.78,
    emissive: '#ffa652',
    maxEmissive: 0.36,
  });
  const steel = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[5][1],
    roughness: 0.42,
    metalness: 0.68,
  });

  const bridgeBlue = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[6][0],
    roughness: 0.44,
    metalness: 0.58,
    emissive: '#62a8d4',
    maxEmissive: 0.28,
  });
  const bridgeDeck = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[6][2],
    roughness: 0.82,
    metalness: 0.15,
  });

  const ubGlass = makeMat(materials, nightEntries, {
    color: '#466a87',
    roughness: 0.24,
    metalness: 0.22,
    emissive: '#ffcf8a',
    maxEmissive: 0.52,
  });
  const ubRibs = makeMat(materials, nightEntries, {
    color: '#8898a6',
    roughness: 0.38,
    metalness: 0.28,
  });

  const herzWall = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[8][0],
    roughness: 0.84,
    emissive: '#ffa85e',
    maxEmissive: 0.38,
  });
  const herzRoof = makeMat(materials, nightEntries, {
    color: LANDMARK_COLORS[8][1],
    roughness: 0.66,
  });

  const gilded = makeMat(materials, nightEntries, {
    color: '#e6be58',
    roughness: 0.34,
    metalness: 0.78,
    emissive: '#ffd573',
    maxEmissive: 0.88,
  });
  const warmGlass = makeMat(materials, nightEntries, {
    color: '#5b4238',
    roughness: 0.28,
    metalness: 0.35,
    emissive: '#ffbe63',
    maxEmissive: 1.05,
  });

  const b = new LandmarkBuilder();

  // =========================================================================
  // 1. FREIBURG MINSTER (x = 38.6, z = 39.1) — 116 m West Tower + Nave + Choir
  // =========================================================================
  {
    const wx = 38.6;
    const wz = 39.1;
    b.setTransform(wx, heightAt(wx, wz), wz, -0.02);

    const tx = -38.0; // West tower sits seamlessly joined to nave at (0.6, 39.1) facing Münsterplatz (-X)

    // Foundation plinth
    b.boxBase(minsterWall, 17.4, 2.8, 17.4, tx, -2.0, 0);

    // Square red-sandstone base shaft (0..42 m)
    b.boxBase(minsterWall, 14.8, 42.0, 14.8, tx, 0, 0);

    // Stepped corner buttresses around square shaft
    const cOff = 7.1;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.boxBase(minsterTrim, 2.5, 16.0, 2.5, tx + sx * cOff, 0, sz * cOff);
        b.boxBase(minsterTrim, 2.0, 14.0, 2.0, tx + sx * (cOff - 0.15), 16.0, sz * (cOff - 0.15));
        b.boxBase(minsterTrim, 1.5, 12.0, 1.5, tx + sx * (cOff - 0.3), 30.0, sz * (cOff - 0.3));
        b.coneBase(minsterTrim, 1.15, 3.8, 4, tx + sx * (cOff - 0.3), 42.0, sz * (cOff - 0.3), Math.PI * 0.25);
      }
    }

    // Stringcourse cornices
    b.boxBase(minsterTrim, 15.8, 0.8, 15.8, tx, 14.0, 0);
    b.boxBase(minsterTrim, 15.6, 0.8, 15.6, tx, 28.0, 0);
    b.boxBase(minsterTrim, 16.2, 1.1, 16.2, tx, 41.5, 0);

    // West Portal Porch facing Münsterplatz (-X)
    b.archWall(minsterTrim, 8.2, 11.2, 2.4, 4.4, 8.0, true, tx - 8.2, 0, 0, Math.PI * 0.5);
    b.boxBase(minsterRecess, 0.6, 7.2, 4.0, tx - 7.3, 0, 0);
    b.gablePrism(minsterTrim, 8.4, 5.2, 2.4, tx - 8.2, 11.2, 0, Math.PI * 0.5);
    b.coneBase(minsterTrim, 0.55, 2.6, 4, tx - 8.4, 16.0, 0, Math.PI * 0.25);

    // Recessed lancet bays on N / S / W walls of square tower
    for (const sz of [-1, 1]) {
      for (const ox of [-2.4, 2.4]) {
        b.boxBase(minsterRecess, 1.6, 11.0, 0.6, tx + ox, 16.0, sz * 7.25);
        b.boxBase(minsterRecess, 1.6, 10.0, 0.6, tx + ox, 30.0, sz * 7.25);
      }
    }
    b.boxBase(minsterRecess, 0.6, 11.0, 2.0, tx - 7.25, 17.5, -2.4);
    b.boxBase(minsterRecess, 0.6, 11.0, 2.0, tx - 7.25, 17.5, 2.4);
    b.boxBase(minsterRecess, 0.6, 10.0, 3.8, tx - 7.25, 30.0, 0);

    // Octagonal Belfry (42..71 m)
    const octRot = Math.PI / 8;
    b.cylBase(minsterWall, 6.2, 6.5, 29.0, 8, tx, 42.0, 0, octRot);

    // 8 octagonal vertical ribs + tall lancet bell openings + 4 gilded clocks
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + octRot;
      const rx = tx + Math.cos(a) * 6.35;
      const rz = Math.sin(a) * 6.35;
      b.boxBase(minsterTrim, 0.9, 31.0, 0.9, rx, 42.0, rz, -a);
      b.coneBase(minsterTrim, 0.72, 4.2, 4, rx, 73.0, rz, -a);

      // Lancet openings on each of the 8 faces
      const fa = (i * Math.PI) / 4;
      const fx = tx + Math.cos(fa) * 5.78;
      const fz = Math.sin(fa) * 5.78;
      b.boxBase(minsterRecess, 0.7, 13.5, 2.2, fx, 54.0, fz, -fa);
      b.boxBase(warmGlass, 0.35, 10.0, 1.4, fx, 55.2, fz, -fa);
    }

    // 4 Gilded Clock Faces on N, S, E, W sides of belfry (y = 48.5 m)
    for (let i = 0; i < 4; i++) {
      const ca = (i * Math.PI) / 2;
      const cx = tx + Math.cos(ca) * 6.18;
      const cz = Math.sin(ca) * 6.18;
      b.discFace(gilded, 1.85, 0.36, 16, cx, 48.5, cz, 0, ca + Math.PI / 2, 0);
      b.discFace(minsterRecess, 1.48, 0.42, 16, cx, 48.5, cz, 0, ca + Math.PI / 2, 0);
      b.discFace(gilded, 0.25, 0.46, 8, cx, 48.5, cz, 0, ca + Math.PI / 2, 0);
    }

    // Pierced gallery collar (70.5..73 m)
    b.ringBand(minsterTrim, 6.7, 5.4, 2.5, 8, tx, 70.5, 0, octRot);

    // Iconic Pierced Octagonal Gothic Openwork Spire (72..113.5 m)
    // Inner dark recessed filigree core so openings read dramatically against the sky
    b.coneBase(minsterRecess, 4.15, 38.5, 8, tx, 72.5, 0, octRot);

    // 8 Prominent carved sandstone spire ribs converging to apex at y = 113.5
    const spireBaseY = 72.0;
    const spireApexY = 113.5;
    const spireR = 5.45;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + octRot;
      b.strut(
        minsterTrim,
        0.34,
        tx + Math.cos(a) * spireR,
        spireBaseY,
        Math.sin(a) * spireR,
        tx,
        spireApexY,
        0,
        6,
      );
      // Secondary intermediate rib struts for Gothic openwork tracery
      const aNext = ((i + 1) * Math.PI) / 4 + octRot;
      const aMid = (a + aNext) * 0.5;
      b.strut(
        minsterWall,
        0.22,
        tx + Math.cos(aMid) * (spireR * 0.92),
        spireBaseY + 1.0,
        Math.sin(aMid) * (spireR * 0.92),
        tx,
        spireApexY - 3.5,
        0,
        5,
      );
    }

    // Horizontal pierced stone tracery rings up the spire
    for (let k = 0; k < 6; k++) {
      const frac = 0.14 + k * 0.14;
      const ry = THREE.MathUtils.lerp(spireBaseY, spireApexY, frac);
      const rr = spireR * (1 - frac);
      b.ringBand(minsterTrim, rr + 0.18, Math.max(0.25, rr - 0.55), 0.72, 8, tx, ry, 0, octRot);
    }

    // Finial Kreuzblume & gilded cross reaching 116 m
    b.cylBase(minsterTrim, 0.35, 0.75, 1.6, 8, tx, 113.0, 0);
    b.cylBase(gilded, 0.12, 0.14, 2.2, 6, tx, 114.2, 0);
    b.box(gilded, 0.16, 0.22, 1.45, tx, 115.4, 0);

    // Nave, Side Aisles, Buttresses, Transept & Choir extending East (-30..+46)
    b.boxBase(minsterWall, 39.0, 24.5, 15.0, -10.5, -1.5, 0);
    b.gablePrism(minsterRoof, 15.6, 11.2, 39.0, -10.5, 23.0, 0, Math.PI * 0.5);

    // Side aisles & sloped roofs
    for (const sz of [-1, 1]) {
      b.boxBase(minsterWall, 38.0, 14.0, 6.2, -10.5, -1.5, sz * 10.6);
      b.box(minsterRoof, 38.2, 0.8, 7.2, -10.5, 14.6, sz * 10.6, sz * 0.32, 0, 0);

      // 6 Gothic buttresses + flying buttress struts per side
      for (let i = 0; i < 6; i++) {
        const bx = -27.0 + i * 6.6;
        b.boxBase(minsterTrim, 1.3, 16.5, 2.4, bx, 0, sz * 14.2);
        b.coneBase(minsterTrim, 0.85, 3.2, 4, bx, 16.5, sz * 14.2, Math.PI * 0.25);
        b.strut(minsterTrim, 0.38, bx, 16.0, sz * 13.8, bx, 21.8, sz * 7.4, 4);
        b.boxBase(warmGlass, 2.1, 7.5, 0.4, bx + 3.3, 15.0, sz * 7.55);
      }
    }

    // Transept (x = +9, spanning z = -22..+22)
    b.boxBase(minsterWall, 14.5, 24.5, 44.0, 9.5, -1.5, 0);
    b.gablePrism(minsterRoof, 15.2, 11.0, 44.4, 9.5, 23.0, 0, 0);
    // Crossing turret flèche
    b.cylBase(minsterRoof, 1.5, 1.8, 6.0, 8, 9.5, 33.5, 0);
    b.coneBase(minsterRoof, 1.65, 10.5, 8, 9.5, 39.5, 0);
    b.cylBase(gilded, 0.08, 0.08, 2.0, 6, 9.5, 49.8, 0);

    // Twin Hahnentürme flanking the choir (x = +17.5, z = ±11.2)
    for (const sz of [-1, 1]) {
      const hx = 17.5;
      const hz = sz * 11.2;
      b.boxBase(minsterWall, 7.2, 34.0, 7.2, hx, -1.5, hz);
      b.cylBase(minsterTrim, 3.2, 3.6, 8.0, 8, hx, 32.5, hz, octRot);
      b.coneBase(minsterTrim, 3.35, 15.5, 8, hx, 40.5, hz, octRot);
      b.cylBase(gilded, 0.08, 0.08, 2.2, 6, hx, 55.8, hz);
    }

    // Gothic Choir & Polygonal Apse (x = +16..+45)
    b.boxBase(minsterWall, 24.0, 24.0, 14.6, 28.0, -1.5, 0);
    b.gablePrism(minsterRoof, 15.0, 10.6, 24.0, 28.0, 22.5, 0, Math.PI * 0.5);
    b.cylBase(minsterWall, 7.5, 7.8, 24.0, 10, 40.0, -1.5, 0);
    b.coneBase(minsterRoof, 7.9, 10.5, 10, 40.0, 22.5, 0);
    for (let i = -2; i <= 2; i++) {
      const aa = i * 0.45;
      b.boxBase(warmGlass, 0.5, 12.0, 1.8, 40.0 + Math.cos(aa) * 7.6, 8.0, Math.sin(aa) * 7.6, -aa);
      b.boxBase(minsterTrim, 1.5, 19.0, 1.5, 40.0 + Math.cos(aa) * 8.4, 0, Math.sin(aa) * 8.4, -aa);
    }

    b.flushToGroup(group);
  }

  // =========================================================================
  // 2. HISTORISCHES KAUFHAUS (x = 35.0, z = 100.5) — Arcade, Gables & Oriel Turrets
  // =========================================================================
  {
    const wx = 35.0;
    const wz = 100.5;
    b.setTransform(wx, heightAt(wx, wz), wz, -0.29);

    // Main crimson hall body (survey-accurate 22.4 m width facing Münsterplatz)
    b.boxBase(kaufhausWall, 22.4, 15.0, 13.0, 0, -1.5, 0.8);
    // Steep pitched clay roof
    b.gablePrism(kaufhausRoof, 14.4, 11.2, 21.8, 0, 13.5, 0.8, Math.PI * 0.5);

    // 5 Ground-Floor Stone Arcade Arches facing North (-Z) onto Münsterplatz
    const bayW = 4.2;
    const facadeZ = -6.1;
    // Recessed dark arcade shadow gallery behind the arches
    b.boxBase(minsterRecess, 21.2, 6.0, 1.4, 0, 0, -5.3);
    for (let i = 0; i < 5; i++) {
      const bx = (i - 2) * bayW;
      b.archWall(kaufhausStone, bayW + 0.04, 6.5, 1.2, 2.7, 5.1, false, bx, 0, facadeZ, 0);
      // Molded sandstone pier buttress & upper window with mullions
      b.boxBase(kaufhausStone, 0.78, 6.6, 1.5, bx - bayW * 0.5, 0, facadeZ);
      b.boxBase(kaufhausStone, 1.85, 4.2, 0.6, bx, 8.2, facadeZ - 0.15);
      b.boxBase(warmGlass, 1.3, 3.5, 0.68, bx, 8.5, facadeZ - 0.18);
      if (i < 4) {
        // Golden Habsburg coat-of-arms relief plaque between bays
        b.boxBase(gilded, 0.95, 1.6, 0.42, bx + bayW * 0.5, 9.4, facadeZ - 0.24);
      }
    }
    b.boxBase(kaufhausStone, 0.78, 6.6, 1.5, 2.5 * bayW, 0, facadeZ);
    // Eaves cornice molding
    b.boxBase(kaufhausStone, 23.2, 0.75, 15.0, 0, 13.2, 0.5);

    // Roof dormers along Münsterplatz side
    for (const dx of [-6.9, -2.3, 2.3, 6.9]) {
      b.boxBase(kaufhausStone, 1.6, 2.4, 2.0, dx, 15.2, -3.5);
      b.coneBase(kaufhausRoof, 1.25, 2.2, 4, dx, 17.6, -3.5, Math.PI * 0.25);
    }

    // Stepped Medieval Side Gables (Treppengiebel) on East & West ends
    for (const sx of [-1, 1]) {
      b.steppedGable(kaufhausWall, 13.8, 12.2, 1.0, 7, sx * 11.1, 13.6, 0.8, Math.PI * 0.5);
      b.steppedGable(kaufhausStone, 14.2, 12.4, 0.5, 7, sx * 11.4, 13.7, 0.8, Math.PI * 0.5);
    }

    // 2 Iconic Polygonal Corner Oriel Turrets (NW and NE corners)
    for (const sx of [-1, 1]) {
      const tx = sx * 10.8;
      const tz = -6.7;
      // Stepped stone corbels supporting turret above arcade
      b.cylBase(kaufhausStone, 2.15, 0.65, 2.2, 8, tx, 4.6, tz, Math.PI / 8);
      // Octagonal crimson turret shaft
      b.cylBase(kaufhausWall, 2.15, 2.1, 7.6, 8, tx, 6.8, tz, Math.PI / 8);
      // Turret windows
      for (let a = 0; a < 4; a++) {
        const ang = (a * Math.PI) / 2;
        b.boxBase(warmGlass, 0.75, 2.1, 0.3, tx + Math.cos(ang) * 2.08, 9.6, tz + Math.sin(ang) * 2.08, -ang);
      }
      // Patterned colorful conical turret roof (stacked colored octagonal bands)
      b.coneBase(kaufhausRoof, 2.45, 7.4, 8, tx, 14.3, tz, Math.PI / 8);
      b.cylBase(gilded, 1.55, 1.98, 1.45, 8, tx, 15.8, tz, Math.PI / 8);
      b.cylBase(kaufhausGreen, 0.92, 1.38, 1.45, 8, tx, 17.7, tz, Math.PI / 8);
      b.cylBase(gilded, 0.14, 0.16, 1.6, 6, tx, 21.6, tz);
    }

    b.flushToGroup(group);
  }

  // =========================================================================
  // 3. MARTINSTOR (x = -242.7, z = 242.8) — Tram Arch Tower, Clock & Lantern
  // =========================================================================
  {
    const wx = -242.7;
    const wz = 242.8;
    b.setTransform(wx, heightAt(wx, wz), wz, 0.26);

    // Side piers & lower stone base framing the wide tram/pedestrian arch along Z
    b.boxBase(gateBaseStone, 2.9, 9.8, 11.4, -4.35, -1.5, 0);
    b.boxBase(gateBaseStone, 2.9, 9.8, 11.4, 4.35, -1.5, 0);
    // North & South arched stone facades (Z = ±4.5) with open 5.8 m tram portal
    b.archWall(martinstorWall, 11.6, 11.0, 2.4, 5.8, 6.8, true, 0, -1.5, -4.5, 0);
    b.archWall(martinstorWall, 11.6, 11.0, 2.4, 5.8, 6.8, true, 0, -1.5, 4.5, 0);
    // Vault ceiling underside above arch
    b.boxBase(gateBaseStone, 6.4, 2.7, 9.0, 0, 6.8, 0);

    // Upper tower masonry body (9.5..34 m)
    b.boxBase(martinstorWall, 11.2, 24.5, 11.2, 0, 9.5, 0);
    // Sandstone corner quoins & decorative stringcourses
    b.boxBase(gateBaseStone, 11.8, 0.7, 11.8, 0, 17.5, 0);
    b.boxBase(gateBaseStone, 11.8, 0.7, 11.8, 0, 27.5, 0);
    // Timbered corbelled top gallery (31.5..34.5 m)
    b.boxBase(timber, 12.1, 2.8, 12.1, 0, 31.6, 0);

    // Gilded clocks on North & South faces (y = 22.5 m)
    for (const sz of [-1, 1]) {
      b.discFace(gilded, 1.75, 0.35, 16, 0, 22.5, sz * 5.65, 0, 0, 0);
      b.discFace(minsterRecess, 1.42, 0.4, 16, 0, 22.5, sz * 5.68, 0, 0, 0);
      b.discFace(gilded, 0.22, 0.45, 8, 0, 22.5, sz * 5.7, 0, 0, 0);
      // Warm arched gallery windows
      b.boxBase(warmGlass, 1.4, 2.4, 0.4, -2.5, 28.5, sz * 5.58);
      b.boxBase(warmGlass, 1.4, 2.4, 0.4, 2.5, 28.5, sz * 5.58);
    }

    // Steep hipped clay-tile roof (34.4..52.5 m)
    b.coneBase(martinstorRoof, 8.85, 18.2, 4, 0, 34.4, 0, Math.PI * 0.25);
    // Roof dormers
    for (const sz of [-1, 1]) {
      b.boxBase(martinstorWall, 2.0, 2.6, 2.6, 0, 38.5, sz * 4.1);
      b.coneBase(martinstorRoof, 1.45, 2.4, 4, 0, 41.1, sz * 4.1, Math.PI * 0.25);
    }
    // Small turret lantern (Dachreiter) up to 61.5 m
    b.cylBase(copperRoof, 1.45, 1.6, 5.0, 8, 0, 50.0, 0);
    b.boxBase(warmGlass, 1.9, 2.2, 1.9, 0, 51.4, 0);
    b.coneBase(copperRoof, 1.65, 5.2, 8, 0, 55.0, 0);
    b.cylBase(gilded, 0.08, 0.08, 2.0, 6, 0, 60.0, 0);

    b.flushToGroup(group);
  }

  // =========================================================================
  // 4. SCHWABENTOR (x = 142.6, z = 331.9) — Vaulted Portal, Stepped Gables & Clock
  // =========================================================================
  {
    const wx = 142.6;
    const wz = 331.9;
    b.setTransform(wx, heightAt(wx, wz), wz, -0.28);

    // Portal running along local X (Oberlinden street axis)
    b.boxBase(gateBaseStone, 11.4, 9.5, 3.0, 0, -1.5, -4.3);
    b.boxBase(gateBaseStone, 11.4, 9.5, 3.0, 0, -1.5, 4.3);
    b.archWall(schwabentorWall, 11.6, 10.6, 2.4, 5.2, 6.2, false, -4.5, -1.5, 0, Math.PI * 0.5);
    b.archWall(schwabentorWall, 11.6, 10.6, 2.4, 5.2, 6.2, false, 4.5, -1.5, 0, Math.PI * 0.5);
    b.boxBase(gateBaseStone, 9.0, 2.8, 6.0, 0, 6.2, 0);

    // Upper tower stone mass (9..32 m)
    b.boxBase(schwabentorWall, 11.2, 23.0, 11.2, 0, 9.0, 0);
    b.boxBase(gateBaseStone, 11.7, 0.65, 11.7, 0, 16.8, 0);
    b.boxBase(gateBaseStone, 11.7, 0.65, 11.7, 0, 26.2, 0);

    // Clock dials on West & East street faces (y = 21.5 m)
    for (const sx of [-1, 1]) {
      b.discFace(gilded, 1.75, 0.35, 16, sx * 5.65, 21.5, 0, 0, Math.PI * 0.5, 0);
      b.discFace(minsterRecess, 1.42, 0.4, 16, sx * 5.68, 21.5, 0, 0, Math.PI * 0.5, 0);
      b.discFace(gilded, 0.22, 0.45, 8, sx * 5.7, 21.5, 0, 0, Math.PI * 0.5, 0);
      b.boxBase(warmGlass, 1.3, 2.2, 0.4, sx * 5.58, 28.0, -2.3);
      b.boxBase(warmGlass, 1.3, 2.2, 0.4, sx * 5.58, 28.0, 2.3);
    }

    // Steep pitched roof + stepped gables on North & South parapet walls
    b.gablePrism(schwabentorRoof, 11.8, 13.5, 10.8, 0, 32.0, 0, 0);
    for (const sz of [-1, 1]) {
      b.steppedGable(schwabentorWall, 11.6, 13.6, 1.0, 6, 0, 32.0, sz * 5.4, 0);
    }

    // Crowning octagonal cupola lantern & onion-inspired spirelet reaching ~62 m
    b.cylBase(schwabentorWall, 1.55, 1.75, 5.5, 8, 0, 44.5, 0);
    b.cylBase(copperRoof, 2.2, 1.85, 2.2, 8, 0, 50.0, 0);
    b.coneBase(copperRoof, 1.75, 8.2, 8, 0, 52.2, 0);
    b.cylBase(gilded, 0.09, 0.09, 2.4, 6, 0, 60.2, 0);

    b.flushToGroup(group);
  }

  // =========================================================================
  // 5. SCHLOSSBERGTURM (x = 726.3, z = 95.7) — 35 m Hyperboloid Timber Lattice
  // =========================================================================
  {
    const wx = 726.3;
    const wz = 95.7;
    b.setTransform(wx, heightAt(wx, wz), wz, 0);

    // Embedded stone plinth so hilltop slope never exposes gaps
    b.cylBase(gateBaseStone, 5.4, 6.2, 3.6, 16, 0, -3.2, 0);

    // 18 clockwise + 18 counter-clockwise straight Douglas-fir glulam struts
    // forming a true ruled hyperboloid basket from y = 0.4 m to y = 33.0 m
    const numStruts = 18;
    const yBot = 0.4;
    const yTop = 33.0;
    const rBot = 4.65;
    const rTop = 4.05;
    const twistRad = THREE.MathUtils.degToRad(102);

    for (let i = 0; i < numStruts; i++) {
      const a0 = (i / numStruts) * Math.PI * 2;
      // Outer family (+twist)
      const a1p = a0 + twistRad;
      b.strut(
        timber,
        0.15,
        Math.cos(a0) * (rBot + 0.08),
        yBot,
        Math.sin(a0) * (rBot + 0.08),
        Math.cos(a1p) * (rTop + 0.08),
        yTop,
        Math.sin(a1p) * (rTop + 0.08),
        6,
      );
      // Inner family (-twist)
      const a1m = a0 - twistRad;
      b.strut(
        timber,
        0.15,
        Math.cos(a0) * (rBot - 0.08),
        yBot,
        Math.sin(a0) * (rBot - 0.08),
        Math.cos(a1m) * (rTop - 0.08),
        yTop,
        Math.sin(a1m) * (rTop - 0.08),
        6,
      );
    }

    // Timber base & top compression rings
    b.ringBand(steel, 4.9, 4.3, 0.45, 24, 0, 0.25, 0);
    b.ringBand(steel, 4.35, 3.75, 0.45, 24, 0, 32.8, 0);

    // Central steel stair core spine + open stair cage & helical treads
    b.cylBase(steel, 0.42, 0.52, 33.2, 10, 0, 0, 0);
    for (let c = 0; c < 6; c++) {
      const ca = (c / 6) * Math.PI * 2;
      b.strut(steel, 0.11, Math.cos(ca) * 1.55, 0.2, Math.sin(ca) * 1.55, Math.cos(ca) * 1.55, 33.0, Math.sin(ca) * 1.55, 5);
    }
    for (let step = 0; step < 36; step++) {
      const sy = 0.8 + step * 0.9;
      const sa = step * 0.52;
      b.box(steel, 1.2, 0.12, 0.55, Math.cos(sa) * 1.0, sy, Math.sin(sa) * 1.0, 0, -sa, 0);
    }

    // 3 Cantilevered Circular Observation Decks (y = 11 m, 22 m, 33 m)
    const decks: [number, number][] = [
      [11.0, 4.35],
      [22.0, 4.15],
      [33.0, 5.25],
    ];
    for (const [dy, dr] of decks) {
      b.cylBase(steel, dr, dr * 0.96, 0.38, 24, 0, dy, 0);
      b.ringBand(steel, dr + 0.04, dr - 0.12, 0.12, 24, 0, dy + 1.15, 0);
      for (let p = 0; p < 16; p++) {
        const pa = (p / 16) * Math.PI * 2;
        b.strut(steel, 0.05, Math.cos(pa) * (dr - 0.06), dy + 0.35, Math.sin(pa) * (dr - 0.06), Math.cos(pa) * (dr - 0.06), dy + 1.22, Math.sin(pa) * (dr - 0.06), 4);
      }
      // Diagonal underside cantilever struts
      for (let k = 0; k < 6; k++) {
        const ka = (k / 6) * Math.PI * 2;
        b.strut(steel, 0.09, Math.cos(ka) * 1.45, dy - 2.2, Math.sin(ka) * 1.45, Math.cos(ka) * (dr - 0.4), dy, Math.sin(ka) * (dr - 0.4), 5);
      }
    }

    // Central observation flagpole mast rising to 35.8 m
    b.cylBase(steel, 0.08, 0.14, 3.0, 6, 0, 33.2, 0);

    b.flushToGroup(group);
  }

  // =========================================================================
  // 6. WIWILÍBRÜCKE (x = -753.8, z = -49.0) — Heritage Blue Steel Truss Bridge
  // =========================================================================
  {
    const wx = -753.8;
    const wz = -49.0;
    b.setTransform(wx, heightAt(wx, wz), wz, -0.342);

    const deckY = 7.4;
    const halfSpan = 46.0;
    const halfW = 3.85;

    // Stone masonry piers down into rail embankment at ends & center
    for (const px of [-halfSpan, 0, halfSpan]) {
      b.boxBase(gateBaseStone, 3.2, deckY + 3.0, 9.2, px, -3.0, 0);
    }

    // Main bridge deck & end approach ramps sloping to terrain
    b.boxBase(bridgeDeck, halfSpan * 2 + 2.0, 0.65, halfW * 2, 0, deckY - 0.3, 0);
    for (const sx of [-1, 1]) {
      b.strut(bridgeDeck, 0.4, sx * halfSpan, deckY - 0.1, 0, sx * (halfSpan + 24.0), 0.2, 0, 4);
      // Wide sloped ramp slab
      b.box(bridgeDeck, 24.5, 0.55, halfW * 1.9, sx * (halfSpan + 11.8), deckY * 0.5 - 0.1, 0, 0, 0, -sx * 0.29);
      // Side railings along approach ramps
      for (const sz of [-1, 1]) {
        b.strut(bridgeBlue, 0.1, sx * halfSpan, deckY + 1.1, sz * (halfW - 0.15), sx * (halfSpan + 24.0), 1.2, sz * (halfW - 0.15), 4);
      }
    }

    // Two tied-arch steel truss spans (-46..0 and 0..+46) on both sides (z = ±halfW)
    const numSegs = 8;
    const archRise = 8.4;
    for (const spanDir of [-1, 1]) {
      const xStart = spanDir < 0 ? -halfSpan : 0;
      const xEnd = spanDir < 0 ? 0 : halfSpan;

      for (let i = 0; i < numSegs; i++) {
        const t0 = i / numSegs;
        const t1 = (i + 1) / numSegs;
        const ax0 = THREE.MathUtils.lerp(xStart, xEnd, t0);
        const ax1 = THREE.MathUtils.lerp(xStart, xEnd, t1);
        const ay0 = deckY + Math.sin(t0 * Math.PI) * archRise;
        const ay1 = deckY + Math.sin(t1 * Math.PI) * archRise;

        for (const sz of [-1, 1]) {
          const zPos = sz * halfW;
          // Upper arch chord
          b.strut(bridgeBlue, 0.24, ax0, ay0, zPos, ax1, ay1, zPos, 6);
          // Lower tie chord
          b.strut(bridgeBlue, 0.2, ax0, deckY + 0.15, zPos, ax1, deckY + 0.15, zPos, 6);
          // Vertical hanger post
          if (i > 0) {
            b.strut(bridgeBlue, 0.12, ax0, deckY + 0.15, zPos, ax0, ay0, zPos, 5);
          }
          // Diagonal web strut
          b.strut(bridgeBlue, 0.1, ax0, deckY + 0.15, zPos, ax1, ay1, zPos, 4);
        }

        // Overhead lateral cross bracing near crown
        if (i >= 2 && i <= numSegs - 2) {
          b.strut(bridgeBlue, 0.15, ax0, ay0, -halfW, ax0, ay0, halfW, 5);
        }
      }
    }

    // Twin ornate lattice portal towers at center & ends (x = -46, 0, +46)
    for (const tx of [-halfSpan, 0, halfSpan]) {
      const towerH = tx === 0 ? 18.8 : 16.5;
      for (const sz of [-1, 1]) {
        const tz = sz * (halfW + 0.2);
        b.boxBase(bridgeBlue, 1.3, towerH - deckY + 2.0, 1.3, tx, deckY - 2.0, tz);
        b.coneBase(bridgeBlue, 0.95, 2.4, 4, tx, towerH, tz, Math.PI * 0.25);
        b.cylBase(gilded, 0.08, 0.08, 1.4, 6, tx, towerH + 2.3, tz);
      }
      // Portal cross-beam connecting twin tower posts overhead
      const portalY = tx === 0 ? 15.8 : 14.0;
      b.box(bridgeBlue, 1.1, 1.2, halfW * 2 + 0.6, tx, portalY, 0);
      b.archWall(bridgeBlue, halfW * 2 + 0.4, 2.6, 0.7, halfW * 1.5, 1.9, false, tx, portalY - 2.5, 0, Math.PI * 0.5);
    }

    b.flushToGroup(group);
  }

  // =========================================================================
  // 7. UNIVERSITY LIBRARY UB FREIBURG (x = -541.0, z = 182.0) — Faceted Glass
  // =========================================================================
  {
    const wx = -541.0;
    const wz = 182.0;
    b.setTransform(wx, heightAt(wx, wz), wz, 0.28);

    // Granite plinth podium
    b.boxBase(gateBaseStone, 66.0, 4.5, 44.0, 0, -1.8, 0);

    // Main faceted dark-glass crystalline upper volumes
    b.slantedPrism(
      ubGlass,
      [
        [-30.0, -19.0],
        [29.0, -19.0],
        [33.5, 0],
        [27.0, 19.0],
        [-28.0, 19.0],
        [-34.0, 3.0],
      ],
      20.0,
      0,
      2.6,
      0,
    );

    // Upper cantilevered crystalline sky-crown tilted prism
    b.slantedPrism(
      ubGlass,
      [
        [-26.0, -16.5],
        [26.0, -16.5],
        [31.5, -1.0],
        [23.0, 16.5],
        [-25.0, 16.5],
        [-31.0, 2.0],
      ],
      7.2,
      1.8,
      22.2,
      0,
    );

    // Slanted crystalline bevel facade panels on West & East ends
    b.box(ubGlass, 10.0, 24.0, 37.0, -29.5, 15.0, 0, 0, 0, -0.22);
    b.box(ubGlass, 10.0, 24.0, 37.0, 29.0, 15.0, 0, 0, 0, 0.24);

    // Geometric vertical & diagrid steel facade ribs framing the glass facets
    for (let i = -5; i <= 5; i++) {
      const rx = i * 5.2;
      for (const sz of [-1, 1]) {
        b.boxBase(ubRibs, 0.42, 26.2, 0.85, rx, 2.6, sz * 19.1);
      }
    }
    // Horizontal cantilevered band & upper crown rim
    b.boxBase(ubRibs, 65.5, 1.1, 39.2, 0, 22.0, 0);
    b.boxBase(ubRibs, 61.0, 1.2, 34.0, 1.8, 29.0, 0);
    // Diagonal facade ribs on main N & S flanks
    for (let i = -4; i <= 4; i += 2) {
      const rx = i * 5.4;
      for (const sz of [-1, 1]) {
        b.strut(ubRibs, 0.2, rx, 3.0, sz * 19.2, rx + 5.4, 22.5, sz * 19.2, 4);
        b.strut(ubRibs, 0.2, rx + 5.4, 3.0, sz * 19.2, rx, 22.5, sz * 19.2, 4);
      }
    }
    // Glowing recessed reading terrace slot
    b.boxBase(warmGlass, 48.0, 2.2, 39.4, 0, 14.5, 0);

    b.flushToGroup(group);
  }

  // =========================================================================
  // 8. HERZ-JESU-KIRCHE (x = -1139.1, z = -128.2) — Twin Spires & Rose Window
  // =========================================================================
  {
    const wx = -1139.1;
    const wz = -128.2;
    b.setTransform(wx, heightAt(wx, wz), wz, 0.05);

    // Central nave, aisles & transept
    b.boxBase(herzWall, 42.0, 18.5, 13.8, -4.0, -1.5, 0);
    b.gablePrism(herzRoof, 14.4, 9.8, 42.0, -4.0, 17.0, 0, Math.PI * 0.5);
    for (const sz of [-1, 1]) {
      b.boxBase(herzWall, 36.0, 11.2, 5.2, -4.0, -1.5, sz * 9.5);
      b.box(herzRoof, 36.4, 0.7, 6.2, -4.0, 11.6, sz * 9.5, sz * 0.34, 0, 0);
    }
    // Transept & polygonal apse
    b.boxBase(herzWall, 12.0, 18.5, 30.0, -12.0, -1.5, 0);
    b.gablePrism(herzRoof, 12.6, 9.2, 30.4, -12.0, 17.0, 0, 0);
    b.cylBase(herzWall, 6.6, 6.8, 18.0, 8, -26.0, -1.5, 0);
    b.coneBase(herzRoof, 7.0, 8.8, 8, -26.0, 16.5, 0);

    // Front gable facade facing Stühlinger Kirchplatz (+X)
    b.archWall(herzWall, 12.0, 19.0, 1.8, 3.6, 6.6, true, 17.5, 0, 0, Math.PI * 0.5);
    b.gablePrism(herzWall, 12.4, 9.0, 1.6, 17.5, 19.0, 0, Math.PI * 0.5);

    // Central Rose Window above portal (x = 18.3, y = 13.2, z = 0)
    b.discFace(herzWall, 3.15, 0.45, 16, 18.2, 13.2, 0, 0, Math.PI * 0.5, 0);
    b.discFace(warmGlass, 2.65, 0.55, 16, 18.26, 13.2, 0, 0, Math.PI * 0.5, 0);
    // Radial sandstone rose spokes
    for (let s = 0; s < 8; s++) {
      const sa = (s * Math.PI) / 4;
      b.strut(
        herzWall,
        0.11,
        18.54,
        13.2,
        0,
        18.54,
        13.2 + Math.cos(sa) * 2.65,
        Math.sin(sa) * 2.65,
        4,
      );
    }

    // Twin Gothic Sandstone Spires flanking the rose-window facade (x = +17.5, z = ±7.8)
    for (const sz of [-1, 1]) {
      const tz = sz * 7.8;
      const tx = 17.5;
      b.boxBase(herzWall, 7.2, 31.0, 7.2, tx, -1.5, tz);
      // Corner buttresses
      for (const bx of [-1, 1]) {
        for (const bz of [-1, 1]) {
          b.boxBase(herzWall, 1.4, 29.0, 1.4, tx + bx * 3.5, 0, tz + bz * 3.5);
          b.coneBase(herzWall, 0.72, 3.6, 4, tx + bx * 3.5, 31.0, tz + bz * 3.5, Math.PI * 0.25);
        }
      }
      // Octagonal belfry lantern (31..40 m)
      b.cylBase(herzWall, 3.1, 3.4, 9.0, 8, tx, 31.0, tz, Math.PI / 8);
      for (let i = 0; i < 4; i++) {
        const la = (i * Math.PI) / 2;
        b.boxBase(warmGlass, 0.4, 4.6, 1.2, tx + Math.cos(la) * 3.12, 33.2, tz + Math.sin(la) * 3.12, -la);
      }
      // Tall Gothic spire + finial cross reaching 62 m
      b.coneBase(herzWall, 3.25, 20.5, 8, tx, 40.0, tz, Math.PI / 8);
      b.cylBase(gilded, 0.08, 0.08, 2.2, 6, tx, 60.2, tz);
    }

    b.flushToGroup(group);
  }

  let lastNight = -1;
  return {
    materials,
    update(night: number): void {
      if (Math.abs(night - lastNight) < 1e-4) return;
      lastNight = night;
      const clamped = night < 0 ? 0 : night > 1 ? 1 : night;
      for (let i = 0; i < nightEntries.length; i++) {
        const entry = nightEntries[i];
        const t = THREE.MathUtils.smoothstep(clamped, entry.startNight, 0.85);
        entry.mat.emissiveIntensity = t * entry.maxEmissive;
      }
    },
  };
}

export interface MensaHighlightController {
  setVisible(visible: boolean): void;
  update(time: number): void;
}

const SWFR_MENSA_SITES: readonly { name: string; x: number; z: number; radius: number }[] = [
  { name: 'Mensa Rempartstraße', x: -428.3, z: 352.2, radius: 44 },
  { name: 'Mensa Institutsviertel', x: -238.3, z: -733.3, radius: 42 },
  { name: 'Mensa Flugplatz', x: -1407.9, z: -1913.2, radius: 42 },
  { name: 'Mensa Littenweiler', x: 3113.0, z: 1657.9, radius: 40 },
  { name: 'MusiKantine', x: 1551.9, z: 804.4, radius: 36 },
];

/**
 * Adds toggleable 3D highlight halos, translucent vertical beams, and floating
 * SWFR emerald/gold beacons over all five Freiburg Studierendenwerk Mensas.
 */
export function buildMensaHighlights(
  scene: THREE.Scene,
  heightAt: TerrainSampler,
): MensaHighlightController {
  const group = new THREE.Group();
  group.name = 'swfr-mensa-highlights';
  scene.add(group);

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#20b46a',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: '#f2b838',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const pillarMat = new THREE.MeshBasicMaterial({
    color: '#22c574',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const diamondMat = new THREE.MeshStandardMaterial({
    color: '#1f9d5c',
    emissive: '#3be38b',
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.35,
  });

  const pillarGeom = new THREE.CylinderGeometry(1.4, 6.2, 44, 16, 1, true);
  const diamondGeom = new THREE.OctahedronGeometry(5.6, 0);

  const diamonds: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];

  for (let i = 0; i < SWFR_MENSA_SITES.length; i++) {
    const site = SWFR_MENSA_SITES[i];
    const groundY = heightAt(site.x, site.z);

    const innerRingGeo = new THREE.RingGeometry(site.radius * 0.72, site.radius, 48);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRing = new THREE.Mesh(innerRingGeo, ringMat);
    innerRing.position.set(site.x, groundY + 1.15, site.z);
    group.add(innerRing);

    const outerRingGeo = new THREE.RingGeometry(site.radius * 1.03, site.radius * 1.12, 48);
    outerRingGeo.rotateX(-Math.PI / 2);
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.position.set(site.x, groundY + 1.25, site.z);
    group.add(outerRing);

    const pillar = new THREE.Mesh(pillarGeom, pillarMat);
    pillar.position.set(site.x, groundY + 24, site.z);
    group.add(pillar);

    const diamond = new THREE.Mesh(diamondGeom, diamondMat);
    const baseY = groundY + 46;
    diamond.position.set(site.x, baseY, site.z);
    diamond.name = `mensa-beacon-${site.name}`;
    group.add(diamond);
    diamonds.push({ mesh: diamond, baseY, phase: i * 1.15 });
  }

  let visible = true;

  return {
    setVisible(nextVisible: boolean): void {
      visible = nextVisible;
      group.visible = nextVisible;
    },
    update(time: number): void {
      if (!visible) return;
      for (let i = 0; i < diamonds.length; i++) {
        const d = diamonds[i];
        d.mesh.position.y = d.baseY + Math.sin(time * 2.1 + d.phase) * 2.4;
        d.mesh.rotation.y = time * 1.25 + d.phase;
      }
    },
  };
}
