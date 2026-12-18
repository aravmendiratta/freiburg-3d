import type {
  BuildingManifest,
  CityData,
  DecodedBuildingChunk,
  TerrainGrid,
} from '../types/city';
import type { WorkerRequest, WorkerResponse } from './decompress.worker';

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, PendingJob>();

function getWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL('./decompress.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);

    if (!msg.ok) {
      job.reject(new Error(msg.error));
      return;
    }
    job.resolve(msg.data);
  };

  worker.onerror = (event: ErrorEvent) => {
    const err = new Error(event.message || 'Decompression worker error');
    for (const job of pending.values()) {
      job.reject(err);
    }
    pending.clear();
  };

  return worker;
}

function resolveDataUrl(path: string): string {
  const clean = path.replace(/^\.?\//, '');
  return clean.startsWith('data/') ? `./${clean}` : `./data/${clean}`;
}

async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load "${url}": ${res.status} ${res.statusText}`);
  }
  return res.arrayBuffer();
}

function decodeInWorker<T>(
  kind: WorkerRequest['kind'],
  buffer: ArrayBuffer,
  chunkId?: string
): Promise<T> {
  const id = nextId++;
  const activeWorker = getWorker();
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    const req: WorkerRequest = { id, kind, chunkId, buffer };
    activeWorker.postMessage(req, [buffer]);
  });
}

export async function loadTerrain(): Promise<TerrainGrid> {
  const buffer = await fetchBuffer(resolveDataUrl('terrain.bin.gz'));
  return decodeInWorker<TerrainGrid>('terrain', buffer);
}

export async function loadCity(): Promise<CityData> {
  const buffer = await fetchBuffer(resolveDataUrl('city.json.gz'));
  return decodeInWorker<CityData>('city', buffer);
}

export async function loadManifest(): Promise<BuildingManifest> {
  const url = resolveDataUrl('manifest.json');
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load "${url}": ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as BuildingManifest;
}

export async function loadBuildingChunk(
  file: string,
  chunkId?: string
): Promise<DecodedBuildingChunk> {
  const buffer = await fetchBuffer(resolveDataUrl(file));
  const id = chunkId ?? file.replace(/^.*\//, '').replace(/\.bin(\.gz)?$/, '');
  return decodeInWorker<DecodedBuildingChunk>('buildings', buffer, id);
}
