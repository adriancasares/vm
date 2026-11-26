import type { ShapesEntry } from '@models/core';
import { model, openDataset } from '../data/model';
import { GeometryCache } from './GeometryCache';
import type { GeometryData } from './types';

const base = `${import.meta.env.BASE_URL}data/`;
const cache = new GeometryCache<GeometryData>((matchMedia('(max-width: 700px)').matches ? 20 : 50) * 1024 * 1024);
let nationalPromise: Promise<GeometryData> | undefined;

async function shapes(): Promise<ShapesEntry> {
  const s = (await openDataset()).manifest.shapes;
  if (!s) throw new Error('This dataset has no map boundaries.');
  return s;
}

async function load(path: string): Promise<GeometryData> {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`Unable to load map (${response.status}).`);
  const topology = await response.json();
  const counties = model.counties!.geography;
  const states = counties.parent!;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Map processing timed out. Please retry.')); }, 30000);
    const finish = () => { clearTimeout(timer); worker.terminate(); };
    worker.onerror = event => { finish(); reject(new Error(event.message || 'Map processing failed.')); };
    worker.onmessage = (event: MessageEvent<{ data: GeometryData; error?: string }>) => {
      finish();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.data);
    };
    worker.postMessage({
      topology,
      countyIds: counties.ids,
      countyNames: counties.names,
      countyStates: Array.from(counties.parentIndex, i => states.ids[i]),
    });
  });
}

export function nationalGeometry() {
  return (nationalPromise ??= shapes()
    .then(s => load(s.national.file))
    .catch(error => { nationalPromise = undefined; throw error; }));
}

export function pinState(state: string | null) {
  cache.pin(state);
}

export async function stateGeometry(state: string) {
  const file = (await shapes()).stateDetail.file.replace('{state}', state);
  return cache.load(state, () => load(file));
}
