import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { dressWeatherSurface } from '../atmosphere/weather';
import { LANDMARK_COLORS } from '../landmarks/landmarks';
import { BUILDING_PALETTES, applyBuildingShader } from '../shaders/facades';
import { addRooftops } from '../simulation/details';
import type { DecodedBuildingChunk, NotableBuilding } from '../types/city';

// Patch Three.js geometry/mesh prototypes once for sub-millisecond BVH raycasting
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface BuildingManager {
  readonly group: THREE.Group;
  readonly material: THREE.MeshStandardMaterial;
  addBuildingChunk(chunk: DecodedBuildingChunk): THREE.Mesh;
  pickBuilding(
    raycaster: THREE.Raycaster,
    notableBuildings: NotableBuilding[]
  ): NotableBuilding | null;
}

export function createBuildingManager(
  scene: THREE.Scene,
  lite: boolean
): BuildingManager {
  const group = new THREE.Group();
  group.name = 'buildings';
  scene.add(group);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.04,
  });
  applyBuildingShader(material);
  dressWeatherSurface(material);

  // Cache parsed LANDMARK_COLORS as linear THREE.Color tuples
  const landmarkColorCache = new Map<number, [THREE.Color, THREE.Color, THREE.Color]>();
  for (const [key, triple] of Object.entries(LANDMARK_COLORS)) {
    landmarkColorCache.set(Number(key), [
      new THREE.Color(triple[0]),
      new THREE.Color(triple[1]),
      new THREE.Color(triple[2]),
    ]);
  }

  const meshes: THREE.Mesh[] = [];

  return {
    group,
    material,

    addBuildingChunk(chunk: DecodedBuildingChunk): THREE.Mesh {
      const n = chunk.vertexCount;
      const positions = new Float32Array(n * 3);
      const colors = new Float32Array(n * 3);
      const aStyle = new Float32Array(n);
      const aSeed = new Float32Array(n);
      const aLandmark = new Float32Array(n);
      const aUp = new Float32Array(n);
      const stylesU8 = new Uint8Array(n);
      const marksU8 = new Uint8Array(n);

      const [ox, oy, oz] = chunk.origin;
      const rawPos = chunk.positions;
      const meta = chunk.meta;

      const wallCount = BUILDING_PALETTES.walls.length;
      const pitchedCount = BUILDING_PALETTES.pitchedRoofs.length;
      const flatCount = BUILDING_PALETTES.flatRoofs.length;

      for (let i = 0; i < n; i++) {
        const p3 = i * 3;
        positions[p3] = ox + rawPos[p3] * 0.05;
        positions[p3 + 1] = oy + rawPos[p3 + 1] * 0.05;
        positions[p3 + 2] = oz + rawPos[p3 + 2] * 0.05;

        const m4 = i * 4;
        const b0 = meta[m4];     // style 0..7
        const b1 = meta[m4 + 1]; // seed 0..255
        const b2 = meta[m4 + 2]; // landmark 0..8
        const b3 = meta[m4 + 3]; // height above base * 4

        aStyle[i] = b0;
        aSeed[i] = b1;
        aLandmark[i] = b2;
        aUp[i] = b3 * 0.25;
        stylesU8[i] = b0;
        marksU8[i] = b2;

        let color: THREE.Color;
        const lmColors = b2 > 0 ? landmarkColorCache.get(b2) : undefined;
        if (lmColors) {
          if (b0 === 0) {
            color = lmColors[1];
          } else if (b0 === 1 || b0 === 7) {
            color = lmColors[2];
          } else {
            color = lmColors[0];
          }
        } else if (b0 === 7) {
          color = BUILDING_PALETTES.solar;
        } else if (b0 === 0) {
          color = BUILDING_PALETTES.pitchedRoofs[b1 % pitchedCount];
        } else if (b0 === 1) {
          color = BUILDING_PALETTES.flatRoofs[b1 % flatCount];
        } else {
          color = BUILDING_PALETTES.walls[b1 % wallCount];
        }

        colors[p3] = color.r;
        colors[p3 + 1] = color.g;
        colors[p3 + 2] = color.b;
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('aStyle', new THREE.Float32BufferAttribute(aStyle, 1));
      geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(aSeed, 1));
      geometry.setAttribute('aLandmark', new THREE.Float32BufferAttribute(aLandmark, 1));
      geometry.setAttribute('aUp', new THREE.Float32BufferAttribute(aUp, 1));

      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      geometry.computeBoundsTree();

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = chunk.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      meshes.push(mesh);

      const rand = mulberry32(hashString(chunk.id));
      addRooftops(scene, positions, stylesU8, marksU8, rand, lite);

      return mesh;
    },

    pickBuilding(
      raycaster: THREE.Raycaster,
      notableBuildings: NotableBuilding[]
    ): NotableBuilding | null {
      if (notableBuildings.length === 0) return null;

      const landmarksGroup = scene.getObjectByName('freiburg-landmarks');
      const targets: THREE.Object3D[] = [...meshes];
      if (landmarksGroup) {
        landmarksGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            targets.push(obj);
          }
        });
      }
      if (targets.length === 0) return null;

      raycaster.firstHitOnly = true;
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;

      const hitPoint = hits[0].point;
      let best: NotableBuilding | null = null;
      let bestDist = Infinity;

      for (const b of notableBuildings) {
        const dx = hitPoint.x - b.x;
        const dz = hitPoint.z - b.z;
        const dist = Math.hypot(dx, dz);
        const pickRadius = Math.max(b.r * 1.45, 22);
        if (dist <= pickRadius && dist < bestDist) {
          bestDist = dist;
          best = b;
        }
      }

      return best;
    },
  };
}
