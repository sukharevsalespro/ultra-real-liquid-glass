import { edgeField } from '../math/field';
import { RefCache } from './cache';
import type { MapSpec } from './plan';
import { mapKey } from './plan';
import type { RasterJob } from './raster';
import { rasterJob, rasterizeRows } from './raster';

export interface GlassMap {
  /** blob: URL of a PNG, for feImage or mask-image. Valid until the map is released and evicted. */
  url: string;
  /** Size of the PNG in map pixels. */
  width: number;
  height: number;
}

/** Longest the main thread is held by one slice of a map, in ms. */
const SLICE_MS = 4;
const ROWS_PER_STEP = 8;
/** Maps kept after their last user released them. */
const IDLE_MAPS = 32;

/**
 * Source of the map worker. It is assembled from the text of the two functions it runs instead
 * of being a separate file: a file has to be found and emitted by the bundler of whoever uses
 * the library, on that bundler's terms, while a blob: URL needs nothing from it (checked with
 * Vite 8 and Next 16, see DECISIONS.md). The price is that both functions must be
 * self-contained, which deliver.test.ts checks by running this source in an empty realm.
 */
export function mapWorkerSource(): string {
  return (
    `'use strict';var field=${edgeField},raster=${rasterizeRows};` +
    'onmessage=function(event){var id=event.data.id,job=event.data.job;try{' +
    'var canvas=new OffscreenCanvas(job.width,job.height),context=canvas.getContext("2d"),' +
    'image=context.createImageData(job.width,job.height);' +
    'raster(job,field,image.data,0,job.height);context.putImageData(image,0,0);' +
    'canvas.convertToBlob().then(function(blob){postMessage({id:id,blob:blob})},' +
    'function(){postMessage({id:id})})}catch(error){postMessage({id:id})}}'
  );
}

/** Renders a map on the calling thread, yielding to the event loop every {@link SLICE_MS}. */
export async function rasterizeInSlices(job: RasterJob, pixels: Uint8ClampedArray): Promise<void> {
  let row = 0;
  while (row < job.height) {
    const started = performance.now();
    do {
      const end = Math.min(row + ROWS_PER_STEP, job.height);
      rasterizeRows(job, edgeField, pixels, row, end);
      row = end;
    } while (row < job.height && performance.now() - started < SLICE_MS);
    if (row < job.height) await new Promise((resume) => setTimeout(resume));
  }
}

async function renderOnMainThread(job: RasterJob): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = job.width;
  canvas.height = job.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('ultra-real-liquid-glass: no 2D canvas to encode a map with');
  const image = context.createImageData(job.width, job.height);
  await rasterizeInSlices(job, image.data);
  context.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('ultra-real-liquid-glass: the canvas could not encode a map'));
    });
  });
}

interface PendingJob {
  job: RasterJob;
  resolve: (blob: Blob | PromiseLike<Blob>) => void;
}

// undefined until the first map is requested, null once the worker turned out to be unusable.
let worker: Worker | null | undefined;
let lastJobId = 0;
const pending = /* @__PURE__ */ new Map<number, PendingJob>();

/** A job the worker could not finish is rendered here instead. */
function settle(id: number, blob?: Blob): void {
  const entry = pending.get(id);
  if (!entry) return;
  pending.delete(id);
  entry.resolve(blob ?? renderOnMainThread(entry.job));
}

function mapWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function') {
    try {
      const created = new Worker(
        URL.createObjectURL(new Blob([mapWorkerSource()], { type: 'text/javascript' })),
      );
      created.onmessage = (event: MessageEvent<{ id: number; blob?: Blob }>) => {
        settle(event.data.id, event.data.blob);
      };
      created.onerror = () => {
        worker = null;
        created.terminate();
        for (const id of [...pending.keys()]) settle(id);
      };
      worker = created;
    } catch {
      // A Content-Security-Policy without `worker-src blob:` refuses the worker.
    }
  }
  return worker;
}

function renderMap(job: RasterJob): Promise<Blob> {
  const target = mapWorker();
  if (!target) return renderOnMainThread(job);
  return new Promise((resolve) => {
    const id = ++lastJobId;
    pending.set(id, { job, resolve });
    target.postMessage({ id, job });
  });
}

const maps = /* @__PURE__ */ new RefCache<GlassMap>(IDLE_MAPS, (map) => {
  URL.revokeObjectURL(map.url);
});

/**
 * The rendered map for a spec, shared between everything that asks for the same one. Every call
 * must be paired with {@link releaseGlassMap}; the URL stays valid at least until then.
 */
export function acquireGlassMap(spec: MapSpec): Promise<GlassMap> {
  return maps.acquire(mapKey(spec), async () => {
    const job = rasterJob(spec);
    const blob = await renderMap(job);
    return { url: URL.createObjectURL(blob), width: job.width, height: job.height };
  });
}

export function releaseGlassMap(spec: MapSpec): void {
  maps.release(mapKey(spec));
}
