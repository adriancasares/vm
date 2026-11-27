import type { Geometry, Lines } from '../geometry/types.ts';

/** deck.gl binary polygon data. */
export interface PolygonData {
  length: number;
  startIndices: Uint32Array;
  attributes: {
    getPolygon: { value: Float64Array; size: 2 };
    indices: { value: Uint32Array; size: 1 };
  };
}

/** Polygons for some of a geometry's features. `parts[i]` is the geometry's part index for polygon `i`. */
export interface Mesh {
  geometry: Geometry;
  data: PolygonData;
  parts: Uint32Array;
}

// No vertexValid: it only marks ring ends for extruded/wireframe outlines, and
// deck.gl fails on it in binary data. Borders are separate paths.
const polygonData = (positions: Float64Array, triangles: Uint32Array, startIndices: Uint32Array): PolygonData => ({
  length: startIndices.length - 1,
  startIndices,
  attributes: { getPolygon: { value: positions, size: 2 }, indices: { value: triangles, size: 1 } },
});

const partStarts = new WeakMap<Geometry, Uint32Array>();
/** First part index of each feature, plus a final end offset. Parts of a feature are contiguous. */
export function featurePartStarts(g: Geometry): Uint32Array {
  let starts = partStarts.get(g);
  if (!starts) {
    starts = new Uint32Array(g.ids.length + 1);
    let p = 0;
    for (let f = 0; f < g.ids.length; f++) {
      starts[f] = p;
      while (p < g.polygonFeature.length && g.polygonFeature[p] === f) p++;
    }
    starts[g.ids.length] = p;
    partStarts.set(g, starts);
  }
  return starts;
}

const full = new WeakMap<Geometry, Mesh>();
const subsets = new WeakMap<Geometry, Map<string, Mesh>>();
const KEEP_SUBSETS = 16;

/** Every feature, sharing the geometry's buffers. */
export function fullMesh(g: Geometry): Mesh {
  let mesh = full.get(g);
  if (!mesh) {
    const parts = new Uint32Array(g.polygonFeature.length).map((_, i) => i);
    mesh = { geometry: g, data: polygonData(g.positions, g.triangles, g.startIndices), parts };
    full.set(g, mesh);
  }
  return mesh;
}

/**
 * Only `features` (ascending indices), copied into new buffers. Cached per set, so
 * the same subset keeps the same identity and deck.gl doesn't re-upload it.
 */
export function subsetMesh(g: Geometry, features: readonly number[]): Mesh {
  if (features.length === g.ids.length) return fullMesh(g);
  const key = features.join(',');
  let cache = subsets.get(g);
  const hit = cache?.get(key);
  if (hit) {
    cache!.delete(key);
    cache!.set(key, hit);
    return hit;
  }
  const fp = featurePartStarts(g);
  let vertices = 0, indices = 0, count = 0;
  for (const f of features) {
    for (let p = fp[f]; p < fp[f + 1]; p++) {
      vertices += g.startIndices[p + 1] - g.startIndices[p];
      indices += g.triangleStarts[p + 1] - g.triangleStarts[p];
      count++;
    }
  }
  const positions = new Float64Array(vertices * 2), triangles = new Uint32Array(indices);
  const starts = new Uint32Array(count + 1), parts = new Uint32Array(count);
  let v = 0, t = 0, i = 0;
  for (const f of features) {
    for (let p = fp[f]; p < fp[f + 1]; p++) {
      const [v0, v1] = [g.startIndices[p], g.startIndices[p + 1]];
      positions.set(g.positions.subarray(v0 * 2, v1 * 2), v * 2);
      for (let k = g.triangleStarts[p]; k < g.triangleStarts[p + 1]; k++) triangles[t++] = g.triangles[k] - v0 + v;
      starts[i] = v;
      parts[i++] = p;
      v += v1 - v0;
    }
  }
  starts[count] = v;
  const mesh: Mesh = { geometry: g, data: polygonData(positions, triangles, starts), parts };
  if (!cache) subsets.set(g, (cache = new Map()));
  cache.set(key, mesh);
  for (const k of cache.keys()) {
    if (cache.size <= KEEP_SUBSETS) break;
    cache.delete(k);
  }
  return mesh;
}

/** Closed rings (outer and holes) of `features`, as paths. */
export function featureRings(g: Geometry, features: readonly number[]): Lines {
  const fp = featurePartStarts(g);
  const out: Lines = [];
  const rs = g.ringStarts;
  // ringStarts is ascending; walk it alongside the parts.
  let r = 0;
  for (const f of features) {
    for (let p = fp[f]; p < fp[f + 1]; p++) {
      const [v0, v1] = [g.startIndices[p], g.startIndices[p + 1]];
      if (rs[r] > v0) r = 0;
      while (rs[r] < v0) r++;
      for (; r < rs.length - 1 && rs[r] < v1; r++) {
        const ring: number[][] = [];
        for (let k = rs[r]; k < rs[r + 1]; k++) ring.push([g.positions[k * 2], g.positions[k * 2 + 1]]);
        const [first, last] = [ring[0], ring[ring.length - 1]];
        if (first && (first[0] !== last[0] || first[1] !== last[1])) ring.push(first);
        out.push(ring);
      }
    }
  }
  return out;
}
