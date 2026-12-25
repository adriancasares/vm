import type { Topology } from 'topojson-specification';
import { decodeGeometry, transferables } from './decode.ts';
import { decodeMetro, type MetroFile } from '../metros/data.ts';
import type { LoadRequest, LoadResponse, MetroRequest } from './protocol.ts';

// Several levels can live in one file (national.topojson has counties and states),
// so the last few parsed topologies are kept to avoid refetching and reparsing.
const recent = new Map<string, Promise<Topology>>();
const KEEP = 2;

export async function readJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Unable to load map shapes (${res.status}).`);
  return res.json() as Promise<T>;
}

function topology(url: string): Promise<Topology> {
  let pending = recent.get(url);
  if (pending) { recent.delete(url); recent.set(url, pending); return pending; }
  pending = readJson<Topology>(url);
  pending.catch(() => recent.delete(url));
  recent.set(url, pending);
  for (const key of recent.keys()) {
    if (recent.size <= KEEP) break;
    recent.delete(key);
  }
  return pending;
}

/** Fetch, parse and decode one request. Shared by the worker and the main-thread fallback. */
export async function load(req: LoadRequest | MetroRequest): Promise<{ response: LoadResponse; transfer: Transferable[] }> {
  try {
    if ('metro' in req) {
      const metro = decodeMetro(await readJson<MetroFile>(req.url));
      return { response: { id: req.id, metro }, transfer: [metro.positions, metro.triangles, metro.startIndices].map(a => a.buffer as ArrayBuffer) };
    }
    const geometry = decodeGeometry({ topology: await topology(req.url), object: req.object, level: req.level });
    return { response: { id: req.id, geometry }, transfer: transferables(geometry) };
  } catch (e) {
    return { response: { id: req.id, error: e instanceof Error ? e.message : 'Map shapes failed to load.' }, transfer: [] };
  }
}
