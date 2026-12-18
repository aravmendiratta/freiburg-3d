import type * as THREE from 'three';

export const ORIGIN_LAT = 47.9959;
export const ORIGIN_LON = 7.8522;

export type TimeMode = 'day' | 'night';
export type DragMode = 'pan' | 'orbit';
export type PlaceCategory = 'all' | 'landmarks' | 'campus' | 'mensa';

export type AreaKind = 'green' | 'wood' | 'plaza' | 'pitch' | 'water' | 'vineyard';

export type LineKind =
  | 'road'
  | 'cycle'
  | 'walk'
  | 'path'
  | 'tram'
  | 'rail'
  | 'water'
  | 'baechle';

export interface CityArea {
  k: AreaKind;
  r: [number, number][][];
}

export interface CityLine {
  k: LineKind;
  w: number;
  o?: 0 | 1;
  b?: 0 | 1;
  p: [number, number][];
}

export interface NotableBuilding {
  x: number;
  z: number;
  h: number;
  r: number;
  name: string;
  category: string;
  facts?: [string, string][];
}

export interface CityData {
  bounds: [number, number, number, number];
  areas: CityArea[];
  lines: CityLine[];
  trees: number[];
  notableBuildings: NotableBuilding[];
}

export interface TerrainGrid {
  innerX0: number;
  innerX1: number;
  innerZ0: number;
  innerZ1: number;
  innerStep: number;
  outerX0: number;
  outerX1: number;
  outerZ0: number;
  outerZ1: number;
  outerStep: number;
  originLat: number;
  originLon: number;
  innerNx: number;
  innerNz: number;
  outerNx: number;
  outerNz: number;
  innerHeights: Float32Array;
  outerHeights: Float32Array;
}

export type TerrainSampler = (x: number, z: number) => number;

export interface ChunkDescriptor {
  id: string;
  file: string;
  cx: number;
  cz: number;
  radius: number;
  vertexCount: number;
}

export interface BuildingManifest {
  chunks: ChunkDescriptor[];
}

export interface DecodedBuildingChunk {
  id: string;
  origin: [number, number, number];
  vertexCount: number;
  positions: Int16Array;
  meta: Uint8Array;
}

export interface SharedUniforms {
  night: { value: number };
  time: { value: number };
  zenith: { value: THREE.Color };
  horizon: { value: THREE.Color };
  sunColor: { value: THREE.Color };
  sunDir: { value: THREE.Vector3 };
  cover: { value: number };
  baechleGlow: { value: number };
}

export type StopCategory = 'landmarks' | 'campus' | 'mensa';

export interface TourStop {
  id: string;
  label: string;
  pinLabel?: string;
  category: StopCategory;
  isMensa?: boolean;
  kicker: string;
  title: string;
  text: string;
  facts: [string, string][];
  eye: [number, number, number];
  target: [number, number, number];
  tag?: [number, number, number];
  landmarkId?: number;
}
