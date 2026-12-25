import { stateFips } from '../ids.ts';
import { GeometryCache } from './cache.ts';
import type { MetroIndex, MetroShapes } from '../metros/data.ts';
import { MetroSource } from '../metros/source.ts';
import { load, readJson } from './fetch.ts';
import type { LoadRequest, LoadResponse, MetroRequest } from './protocol.ts';
import type { Geometry, Level, ShapeKind } from './types.ts';

export interface ShapeFile {
  /** Path relative to the source's base URL. In detail files, `{state}` is replaced by the state FIPS. */
  file: string;
  /** Object name inside the topology. */
  object: string;
}

export interface ShapeFiles {
  national: Record<Level, ShapeFile>;
  /**
   * Per-state detail files. Levels without one draw the national file everywhere.
   * `water` has only these: a state's water is drawn when the map is zoomed to it.
   */
  detail: Partial<Record<ShapeKind, ShapeFile>>;
  /** Local detail for urban areas. In `file`, `{metro}` is replaced by an id from `index`. */
  metros?: { index: string; file: string };
}

/** The data CDN's layout (the `shapes` entry of its manifest). */
export const DEFAULT_SHAPE_FILES: ShapeFiles = {
  national: {
    state: { file: 'geo/shapes/national.topojson', object: 'states' },
    county: { file: 'geo/shapes/national.topojson', object: 'counties' },
    cd: { file: 'geo/shapes/cd.topojson', object: 'cds' },
  },
  detail: {
    county: { file: 'geo/shapes/state/{state}.topojson', object: 'counties' },
    cd: { file: 'geo/shapes/state/{state}.topojson', object: 'cds' },
    water: { file: 'geo/water/state/{state}.topojson', object: 'water' },
  },
  metros: { index: 'geo/metros/index.json', file: 'geo/metros/{metro}.json' },
};

export interface ShapeSourceOptions {
  /** Where shape files live; relative URLs resolve against the page. */
  baseUrl: string;
  files?: ShapeFiles;
  /** Cache budget in bytes. Defaults to ~50 MB desktop, ~20 MB on small screens. */
  budget?: number;
  /** Decode off the main thread (default, when Workers exist). `false` decodes inline. */
  worker?: boolean;
}

/**
 * Loads shapes per level, national or per-state detail. One source is shared by
 * every map that uses the same shapes, so they share its cache and worker.
 */
export interface ShapeSource {
  /** Whether `level` has per-state detail files. */
  hasDetail(level: ShapeKind): boolean;
  /** Already-loaded geometry, for rendering synchronously. */
  peek(level: ShapeKind, state?: string): Geometry | undefined;
  load(level: ShapeKind, state?: string): Promise<Geometry>;
  /** Start loading without waiting, e.g. on hover. Errors are dropped; `load` retries. */
  prefetch(level: ShapeKind, state?: string): void;
  /** Keep geometry cached while a map shows it. */
  retain(level: ShapeKind, state?: string): () => void;
  /** Local detail for `<MetroDetail>`, when the source has any. */
  metros?: MetroSource;
}

const TIMEOUT = 30_000;

const small = () => typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
const defaultBudget = () => (small() ? 20 : 50) * 1024 * 1024;

/** Runs load requests in one long-lived worker, falling back to the main thread. */
function createLoader(useWorker: boolean) {
  let worker: Worker | undefined;
  let nextId = 0;
  const waiting = new Map<number, { resolve: (g: never) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  const settle = ({ data }: { data: LoadResponse }) => {
    const w = waiting.get(data.id);
    if (!w) return;
    waiting.delete(data.id);
    clearTimeout(w.timer);
    if ('error' in data) w.reject(new Error(data.error));
    else w.resolve(('metro' in data ? data.metro : data.geometry) as never);
  };

  const spawn = () => {
    if (worker || !useWorker || typeof Worker === 'undefined') return worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch {
      useWorker = false;
      return undefined;
    }
    worker.onmessage = settle;
    worker.onerror = event => {
      // A crashed worker fails everything in flight; the next request starts a fresh one.
      worker?.terminate();
      worker = undefined;
      for (const [id, w] of waiting) {
        clearTimeout(w.timer);
        w.reject(new Error(event.message || 'Map processing failed.'));
        waiting.delete(id);
      }
    };
    return worker;
  };

  return <T extends Geometry | MetroShapes>(req: Omit<LoadRequest, 'id'> | Omit<MetroRequest, 'id'>) =>
    new Promise<T>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error('Map processing timed out. Please retry.'));
      }, TIMEOUT);
      waiting.set(id, { resolve, reject, timer });
      const w = spawn();
      if (w) w.postMessage({ ...req, id });
      else void load({ ...req, id }).then(({ response }) => settle({ data: response }));
    });
}

export function createShapeSource({ baseUrl, files = DEFAULT_SHAPE_FILES, budget, worker = true }: ShapeSourceOptions): ShapeSource {
  const cache = new GeometryCache<Geometry>(budget ?? defaultBudget());
  const run = createLoader(worker);
  const base = new URL(baseUrl, typeof location === 'undefined' ? undefined : location.href);

  /** Cache key and file for a request; `state` is ignored for levels without detail files. */
  function resolve(level: ShapeKind, state?: string) {
    const detail = files.detail[level];
    const fips = state === undefined ? undefined : stateFips(state);
    if (state !== undefined && !fips) throw new Error(`Unknown state "${state}".`);
    if (detail && fips) {
      return { key: `${level}/${fips}`, file: detail.file.replace('{state}', fips), object: detail.object };
    }
    const national = level === 'water' ? undefined : files.national[level];
    if (!national) throw new Error(`No "${level}" shapes${fips ? ` for ${fips}` : ''}.`);
    return { key: level, file: national.file, object: national.object };
  }

  const source: ShapeSource = {
    hasDetail: level => Boolean(files.detail[level]),
    peek: (level, state) => cache.peek(resolve(level, state).key),
    load(level, state) {
      const { key, file, object } = resolve(level, state);
      return cache.load(key, () => run<Geometry>({ url: new URL(file, base).href, object, level }));
    },
    prefetch(level, state) {
      source.load(level, state).catch(() => {});
    },
    retain: (level, state) => cache.retain(resolve(level, state).key),
    metros: files.metros && new MetroSource({
      index: () => readJson<MetroIndex>(new URL(files.metros!.index, base).href),
      metro: id => run<MetroShapes>({ url: new URL(files.metros!.file.replace('{metro}', id), base).href, metro: true }),
    }, (small() ? 5 : 12) * 1024 * 1024),
  };
  return source;
}
