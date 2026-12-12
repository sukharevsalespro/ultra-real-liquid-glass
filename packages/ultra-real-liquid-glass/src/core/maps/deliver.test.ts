import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { edgeField } from '../math/field';
import { mapWorkerSource, rasterizeInSlices } from './deliver';
import type { MapSpec } from './plan';
import type { RasterJob } from './raster';
import { rasterJob, rasterizeRows } from './raster';

const SPECS: Record<string, MapSpec> = {
  'displacement, circular corners': {
    kind: 'displacement',
    width: 90,
    height: 40,
    radius: 20,
    shape: 'round',
    bezel: 12,
    margin: 0,
    profile: 'convex',
    density: 2,
    ior: 1.5,
    thickness: 12,
    dither: false,
  },
  'dithered displacement, tight superellipse corners, margin': {
    kind: 'displacement',
    width: 80,
    height: 60,
    radius: 9,
    shape: 'squircle',
    bezel: 24,
    margin: 5,
    profile: 'lip',
    density: 3,
    ior: 1.5,
    thickness: 90,
    dither: true,
  },
  light: {
    kind: 'light',
    width: 64,
    height: 64,
    radius: 5,
    shape: 'round',
    bezel: 19.2,
    margin: 0,
    profile: 'convex',
    density: 3,
  },
};

function renderDirectly(job: RasterJob): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(job.width * job.height * 4);
  rasterizeRows(job, edgeField, pixels, 0, job.height);
  return pixels;
}

function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  return Buffer.from(a.buffer, a.byteOffset, a.length).equals(
    Buffer.from(b.buffer, b.byteOffset, b.length),
  );
}

interface WorkerRealm {
  onmessage: (event: { data: { id: number; job: RasterJob } }) => void;
  posted: { id: number; blob?: Uint8ClampedArray }[];
  failCanvas: boolean;
}

/**
 * Runs the worker source in a fresh V8 context that has the language built-ins and a stand-in
 * for OffscreenCanvas, and nothing of this module: an identifier the source took from the
 * library's scope would be a ReferenceError here, as it would be in a real worker.
 */
function startWorker(): WorkerRealm {
  const realm = vm.createContext({});
  vm.runInContext(
    `var onmessage, posted = [], failCanvas = false;
     function postMessage(message) { posted.push(message); }
     function OffscreenCanvas(width, height) { this.width = width; this.height = height; }
     OffscreenCanvas.prototype.getContext = function () {
       var canvas = this;
       return failCanvas ? null : {
         createImageData: function (width, height) {
           return { data: new Uint8ClampedArray(width * height * 4) };
         },
         putImageData: function (image) { canvas.pixels = image.data; },
       };
     };
     OffscreenCanvas.prototype.convertToBlob = function () {
       var pixels = this.pixels;
       return { then: function (resolve) { resolve(pixels); } };
     };`,
    realm,
  );
  vm.runInContext(mapWorkerSource(), realm);
  return realm as unknown as WorkerRealm;
}

describe('map worker', () => {
  for (const [name, spec] of Object.entries(SPECS)) {
    it(`renders the same bytes as the main thread, without the library's scope (${name})`, () => {
      const job = rasterJob(spec);
      const realm = startWorker();
      realm.onmessage({ data: { id: 7, job } });

      expect(realm.posted).toHaveLength(1);
      expect(realm.posted[0].id).toBe(7);
      const fromWorker = realm.posted[0].blob;
      if (!fromWorker) throw new Error('the worker posted no result');
      const direct = renderDirectly(job);
      expect(fromWorker.length).toBe(direct.length);
      expect(sameBytes(fromWorker, direct)).toBe(true);
      // Guards the comparison itself: an untouched buffer would not match either.
      expect(direct.some((byte) => byte !== 0 && byte !== 128 && byte !== 255)).toBe(true);
    });
  }

  it('answers without a blob when it cannot render, so the caller falls back', () => {
    const realm = startWorker();
    realm.failCanvas = true;
    realm.onmessage({ data: { id: 3, job: rasterJob(SPECS.light) } });
    expect(JSON.stringify(realm.posted)).toBe('[{"id":3}]');
  });

  it('is a classic script: no module syntax a blob worker could not load', () => {
    const source = mapWorkerSource();
    expect(source.startsWith("'use strict';")).toBe(true);
    expect(source).not.toMatch(/\bimport\b|\bexport\b|\brequire\(/);
  });
});

describe('rasterizeInSlices', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the same bytes as one pass', async () => {
    for (const spec of Object.values(SPECS)) {
      const job = rasterJob(spec);
      const pixels = new Uint8ClampedArray(job.width * job.height * 4);
      await rasterizeInSlices(job, pixels);
      expect(sameBytes(pixels, renderDirectly(job))).toBe(true);
    }
  });

  it('hands the thread back once a slice has run for 4 ms', async () => {
    const job = rasterJob(SPECS.light);
    expect(job.height).toBe(192);
    // Every look at the clock costs 1.5 ms: a slice starts at t, and after its third step of
    // 8 rows 4.5 ms have passed. 192 rows are 24 steps, 8 slices and 7 pauses between them.
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1.5));
    const pause = vi.spyOn(globalThis, 'setTimeout');
    const rowsAtPause: number[] = [];
    const pixels = new Uint8ClampedArray(job.width * job.height * 4);
    const rowsDone = () => {
      // The light map is transparent white where it was filled and all zero where it was not.
      let row = 0;
      while (row < job.height && pixels[row * job.width * 4] === 255) row++;
      return row;
    };
    pause.mockImplementation(((resume: () => void) => {
      rowsAtPause.push(rowsDone());
      queueMicrotask(resume);
      return 0;
    }) as unknown as typeof setTimeout);

    await rasterizeInSlices(job, pixels);

    expect(rowsAtPause).toEqual([24, 48, 72, 96, 120, 144, 168]);
    expect(rowsDone()).toBe(192);
  });

  it('does not pause at all when the map is done within one slice', async () => {
    const pause = vi.spyOn(globalThis, 'setTimeout');
    const job = rasterJob({ ...SPECS.light, width: 8, height: 8, density: 1 });
    await rasterizeInSlices(job, new Uint8ClampedArray(job.width * job.height * 4));
    expect(pause).not.toHaveBeenCalled();
  });
});
