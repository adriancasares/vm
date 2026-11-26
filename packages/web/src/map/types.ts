export type Bounds = [number, number, number, number];

/** One polygon of a county unit; multipolygon units produce several. */
export interface MapUnit {
  id: string;
  name: string;
  state: string;
  /** Index into the county geography, or −1 when the shape has no results. */
  index: number;
  center: [number, number];
  rings: number[][][];
}

export interface GeometryData {
  units: MapUnit[];
  positions: Float64Array;
  triangles: Uint32Array;
  startIndices: Uint32Array;
  vertexValid: Uint8Array;
  countyBorders: number[][][];
  /** Interior state borders and national outline; empty for state detail files. */
  stateBorders: number[][][];
  outline: number[][][];
  bounds: Bounds;
  /** Bounds of each state's units, keyed by state FIPS. */
  stateBounds: Record<string, Bounds>;
  bytes: number;
}
