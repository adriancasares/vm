import earcut from 'earcut';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Bounds, Geometry, Lines, ShapeKind } from './types.ts';

export interface DecodeRequest {
  topology: Topology;
  /** Name of the object in `topology.objects` to decode. */
  object: string;
  level: ShapeKind;
}

type Props = { name?: string; state?: string };
type Shape = { id?: string | number; properties?: Props | null };

const empty = (): Bounds => [Infinity, Infinity, -Infinity, -Infinity];

/** Signed shoelace area and centroid of a ring. */
function ringCentroid(ring: Position[]): { area: number; x: number; y: number } {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += cross;
    cx += (ring[j][0] + ring[i][0]) * cross;
    cy += (ring[j][1] + ring[i][1]) * cross;
  }
  if (!a) return { area: 0, x: ring[0]?.[0] ?? 0, y: ring[0]?.[1] ?? 0 };
  return { area: Math.abs(a / 2), x: cx / (3 * a), y: cy / (3 * a) };
}

/** Decode one TopoJSON object into triangulated polygons and border meshes. Runs in the geometry worker. */
export function decodeGeometry({ topology, object, level }: DecodeRequest): Geometry {
  const obj = topology.objects[object] as GeometryCollection | undefined;
  if (!obj) throw new Error(`Shapes have no "${object}" object.`);
  const stateOf = (g: Shape) => g.properties?.state ?? String(g.id).slice(0, 2);

  const ids: string[] = [], names: string[] = [], states: string[] = [];
  const polygonFeature: number[] = [], positions: number[] = [], triangles: number[] = [], starts = [0], triangleStarts = [0], ringStarts: number[] = [];
  const featureBounds: number[] = [], anchors: number[] = [];
  const bounds = empty();
  const stateBounds: Record<string, Bounds> = {};

  for (const shape of obj.geometries) {
    const g = shape as Shape;
    const f = feature(topology, shape) as Feature;
    const index = ids.length;
    const state = stateOf(g);
    ids.push(String(g.id));
    names.push(g.properties?.name ?? String(g.id));
    states.push(state);

    const fb = empty();
    const sb = (stateBounds[state] ??= empty());
    let best = { area: -1, x: NaN, y: NaN };
    const geom = f.geometry as Polygon | MultiPolygon | null;
    const parts = !geom ? [] : geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    for (const rings of parts) {
      const outer = rings[0];
      if (!outer?.length) continue;
      for (const [x, y] of outer) {
        for (const b of [bounds, sb, fb]) {
          if (x < b[0]) b[0] = x;
          if (y < b[1]) b[1] = y;
          if (x > b[2]) b[2] = x;
          if (y > b[3]) b[3] = y;
        }
      }
      const c = ringCentroid(outer);
      if (c.area > best.area) best = c;

      const flat: number[] = [], holes: number[] = [];
      for (const [i, ring] of rings.entries()) {
        if (i) holes.push(flat.length / 2);
        for (const p of ring) flat.push(p[0], p[1]);
      }
      const offset = positions.length / 2;
      ringStarts.push(offset, ...holes.map(h => h + offset));
      for (const t of earcut(flat, holes, 2)) triangles.push(t + offset);
      for (const n of flat) positions.push(n);
      starts.push(positions.length / 2);
      triangleStarts.push(triangles.length);
      polygonFeature.push(index);
    }
    featureBounds.push(...fb);
    anchors.push(best.x, best.y);
  }

  const lines = (filter: (a: Shape, b: Shape) => boolean, of: GeometryCollection = obj) =>
    mesh(topology, of, (a, b) => filter(a as Shape, b as Shape)).coordinates;
  // Inner borders are meshed per state over that state's shapes only, so the total cost stays linear.
  const byState: Record<string, GeometryCollection['geometries']> = {};
  for (const shape of obj.geometries) (byState[stateOf(shape as Shape)] ??= []).push(shape);
  const innerBorders: Record<string, Lines> = {};
  for (const [state, geometries] of Object.entries(byState)) {
    const inner = lines((a, b) => a !== b, { type: 'GeometryCollection', geometries });
    if (inner.length) innerBorders[state] = inner;
  }
  const result: Geometry = {
    level,
    ids,
    names,
    states,
    polygonFeature: new Uint32Array(polygonFeature),
    positions: new Float64Array(positions),
    triangles: new Uint32Array(triangles),
    startIndices: new Uint32Array(starts),
    triangleStarts: new Uint32Array(triangleStarts),
    ringStarts: new Uint32Array([...ringStarts, positions.length / 2]),
    featureBounds: new Float64Array(featureBounds),
    anchors: new Float64Array(anchors),
    bounds,
    stateBounds,
    innerBorders,
    stateBorders: lines((a, b) => a !== b && stateOf(a) !== stateOf(b)),
    outline: lines((a, b) => a === b),
    bytes: 0,
  };
  const points = (l: Position[][]) => l.reduce((n, line) => n + line.length, 0);
  const innerPoints = Object.values(innerBorders).reduce((n, l) => n + points(l), 0);
  result.bytes =
    result.positions.byteLength + result.triangles.byteLength + result.startIndices.byteLength +
    result.triangleStarts.byteLength + result.ringStarts.byteLength +
    result.polygonFeature.byteLength + result.featureBounds.byteLength + result.anchors.byteLength +
    // Nested arrays of boxed numbers: ~50 bytes per point is a rough upper bound.
    50 * (innerPoints + points(result.stateBorders) + points(result.outline)) +
    100 * ids.length;
  return result;
}

/** Typed-array buffers to transfer (not copy) out of the worker. */
export const transferables = (g: Geometry): Transferable[] =>
  [g.polygonFeature, g.positions, g.triangles, g.startIndices, g.triangleStarts, g.ringStarts, g.featureBounds, g.anchors].map(a => a.buffer as ArrayBuffer);
