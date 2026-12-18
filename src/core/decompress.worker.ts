import { gunzipSync } from 'fflate';
import type { CityData, DecodedBuildingChunk, TerrainGrid } from '../types/city';

export interface WorkerRequest {
  id: number;
  kind: 'terrain' | 'city' | 'buildings';
  chunkId?: string;
  buffer: ArrayBuffer;
}

export type WorkerResponse =
  | { id: number; ok: true; kind: 'terrain'; data: TerrainGrid }
  | { id: number; ok: true; kind: 'city'; data: CityData }
  | { id: number; ok: true; kind: 'buildings'; data: DecodedBuildingChunk }
  | { id: number; ok: false; error: string };

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const workerSelf = self as unknown as WorkerScope;

function maybeGunzip(buffer: ArrayBuffer): Uint8Array {
  const input = new Uint8Array(buffer);
  let out =
    input.length >= 2 && input[0] === 0x1f && input[1] === 0x8b
      ? gunzipSync(input)
      : input;

  // Ensure 4-byte alignment so Float32Array / Uint32Array / Int16Array views never throw
  if (out.byteOffset % 4 !== 0) {
    out = out.slice();
  }
  return out;
}

function parseTerrain(bytes: Uint8Array): { grid: TerrainGrid; transfer: ArrayBuffer[] } {
  if (bytes.byteLength < 64) {
    throw new Error(`Terrain binary too small (${bytes.byteLength} bytes)`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const innerX0 = view.getFloat32(0, true);
  const innerX1 = view.getFloat32(4, true);
  const innerZ0 = view.getFloat32(8, true);
  const innerZ1 = view.getFloat32(12, true);
  const innerStep = view.getFloat32(16, true);
  const outerX0 = view.getFloat32(20, true);
  const outerX1 = view.getFloat32(24, true);
  const outerZ0 = view.getFloat32(28, true);
  const outerZ1 = view.getFloat32(32, true);
  const outerStep = view.getFloat32(36, true);
  const originLat = view.getFloat32(40, true);
  const originLon = view.getFloat32(44, true);

  const innerNx = view.getUint32(48, true);
  const innerNz = view.getUint32(52, true);
  const outerNx = view.getUint32(56, true);
  const outerNz = view.getUint32(60, true);

  const innerCount = innerNx * innerNz;
  const outerCount = outerNx * outerNz;
  const expectedBytes = 64 + (innerCount + outerCount) * 4;

  if (bytes.byteLength < expectedBytes) {
    throw new Error(
      `Terrain binary truncated: expected ${expectedBytes} bytes, got ${bytes.byteLength}`
    );
  }

  const innerOffset = bytes.byteOffset + 64;
  const outerOffset = innerOffset + innerCount * 4;

  const innerHeights = new Float32Array(bytes.buffer, innerOffset, innerCount);
  const outerHeights = new Float32Array(bytes.buffer, outerOffset, outerCount);

  return {
    grid: {
      innerX0,
      innerX1,
      innerZ0,
      innerZ1,
      innerStep,
      outerX0,
      outerX1,
      outerZ0,
      outerZ1,
      outerStep,
      originLat,
      originLon,
      innerNx,
      innerNz,
      outerNx,
      outerNz,
      innerHeights,
      outerHeights,
    },
    transfer: [bytes.buffer as ArrayBuffer],
  };
}

function parseBuildings(
  bytes: Uint8Array,
  chunkId: string
): { chunk: DecodedBuildingChunk; transfer: ArrayBuffer[] } {
  if (bytes.byteLength < 16) {
    throw new Error(`Building chunk "${chunkId}" too small (${bytes.byteLength} bytes)`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vertexCount = view.getUint32(0, true);
  const origin: [number, number, number] = [
    view.getFloat32(4, true),
    view.getFloat32(8, true),
    view.getFloat32(12, true),
  ];

  const expectedBytes = 16 + vertexCount * 10;
  if (bytes.byteLength < expectedBytes) {
    throw new Error(
      `Building chunk "${chunkId}" truncated: expected ${expectedBytes} bytes, got ${bytes.byteLength}`
    );
  }

  const posOffset = bytes.byteOffset + 16;
  const metaOffset = posOffset + vertexCount * 6;

  const positions = new Int16Array(bytes.buffer, posOffset, vertexCount * 3);
  const meta = new Uint8Array(bytes.buffer, metaOffset, vertexCount * 4);

  return {
    chunk: {
      id: chunkId,
      origin,
      vertexCount,
      positions,
      meta,
    },
    transfer: [bytes.buffer as ArrayBuffer],
  };
}

workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const bytes = maybeGunzip(req.buffer);

    if (req.kind === 'city') {
      const jsonText = new TextDecoder('utf-8').decode(bytes);
      const data = JSON.parse(jsonText) as CityData;
      workerSelf.postMessage({ id: req.id, ok: true, kind: 'city', data });
      return;
    }

    if (req.kind === 'terrain') {
      const { grid, transfer } = parseTerrain(bytes);
      workerSelf.postMessage({ id: req.id, ok: true, kind: 'terrain', data: grid }, transfer);
      return;
    }

    const chunkId = req.chunkId ?? 'chunk';
    const { chunk, transfer } = parseBuildings(bytes, chunkId);
    workerSelf.postMessage({ id: req.id, ok: true, kind: 'buildings', data: chunk }, transfer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    workerSelf.postMessage({ id: req.id, ok: false, error: message });
  }
};
