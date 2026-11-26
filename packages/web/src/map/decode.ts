import earcut from 'earcut';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Bounds, GeometryData, MapUnit } from './types';

export interface DecodeRequest {
  /** `counties` always; `states` only in the national file. */
  topology: Topology<{ counties: GeometryCollection; states?: GeometryCollection }>;
  countyIds: string[];
  countyNames: string[];
  countyStates: string[];
}

const stateOf = (id: string | number | undefined) => String(id).slice(0, 2);

/** Decode, canonical alignment and triangulation run once in a dedicated worker. */
export function decodeGeometry({ topology, countyIds, countyNames, countyStates }: DecodeRequest): GeometryData {
  const countyIndex = new Map(countyIds.map((id, i) => [id, i]));
  const units: MapUnit[] = [];
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const stateBounds: Record<string, Bounds> = {};
  const counties = feature(topology, topology.objects.counties) as FeatureCollection<Polygon | MultiPolygon>;

  for (const f of counties.features) {
    const id = String(f.id);
    const index = countyIndex.get(id) ?? -1;
    const state = index >= 0 ? countyStates[index] : stateOf(id);
    const sb = (stateBounds[state] ??= [Infinity, Infinity, -Infinity, -Infinity]);
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const rings of polygons) {
      const outer = rings[0];
      if (!outer?.length) continue;
      for (const [x, y] of outer) {
        for (const b of [bounds, sb]) {
          if (x < b[0]) b[0] = x;
          if (y < b[1]) b[1] = y;
          if (x > b[2]) b[2] = x;
          if (y > b[3]) b[3] = y;
        }
      }
      const center: [number, number] = [
        outer.reduce((n, p) => n + p[0], 0) / outer.length,
        outer.reduce((n, p) => n + p[1], 0) / outer.length,
      ];
      units.push({ id, state, name: index >= 0 ? countyNames[index] : id, index, rings, center });
    }
  }
  units.sort((a, b) => a.index - b.index);

  const positions: number[] = [], triangles: number[] = [], starts = [0], valid: number[] = [];
  for (const unit of units) {
    const flat: number[] = [], holes: number[] = [];
    for (const [i, ring] of unit.rings.entries()) {
      if (i) holes.push(flat.length / 2);
      for (const point of ring) {
        flat.push(point[0], point[1]);
        valid.push(1);
      }
      valid[valid.length - 1] = 0;
    }
    const offset = positions.length / 2;
    for (const index of earcut(flat, holes, 2)) triangles.push(index + offset);
    for (const n of flat) positions.push(n);
    starts.push(positions.length / 2);
  }

  const countyBorders = mesh(topology, topology.objects.counties, (a, b) => a !== b && stateOf(a.id) === stateOf(b.id)).coordinates;
  const statesObj = topology.objects.states;
  const stateBorders = statesObj ? mesh(topology, statesObj, (a, b) => a !== b).coordinates : [];
  const outline = statesObj ? mesh(topology, statesObj, (a, b) => a === b).coordinates : [];
  const result: GeometryData = {
    units,
    positions: new Float64Array(positions),
    triangles: new Uint32Array(triangles),
    startIndices: new Uint32Array(starts),
    vertexValid: new Uint8Array(valid),
    countyBorders,
    stateBorders,
    outline,
    bounds,
    stateBounds,
    bytes: 0,
  };
  result.bytes =
    result.positions.byteLength + result.triangles.byteLength + result.startIndices.byteLength + result.vertexValid.byteLength +
    JSON.stringify({ units, countyBorders, stateBorders, outline }).length * 2;
  return result;
}
