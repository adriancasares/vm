export type Level = 'state' | 'county' | 'cd';

/** What a shape file can hold: a geography level, or water drawn over the map. */
export type ShapeKind = Level | 'water';

/** [x0, y0, x1, y1] in projected meters (Albers USA, y up). */
export type Bounds = [number, number, number, number];

/** Line strings as arrays of [x, y] points, ready for a PathLayer. */
export type Lines = number[][][];

/**
 * Decoded, triangulated shapes for one level. Features keep file order; values
 * aligned to `ids` are the fast path. A feature can have several polygon parts.
 */
export interface Geometry {
  level: ShapeKind;
  ids: string[];
  names: string[];
  /** State FIPS per feature. */
  states: string[];
  /** Feature index per polygon part. */
  polygonFeature: Uint32Array;
  /** Flat x/y per vertex, all parts concatenated; deck.gl binary polygon data. */
  positions: Float64Array;
  triangles: Uint32Array;
  /** Vertex offset where each polygon part starts, plus a final end offset. */
  startIndices: Uint32Array;
  /** Offset into `triangles` where each polygon part's triangles start, plus a final end offset. */
  triangleStarts: Uint32Array;
  /** Vertex offset where each ring (outer or hole) starts, plus a final end offset. */
  ringStarts: Uint32Array;
  /** Per-feature bounds, 4 numbers each. */
  featureBounds: Float64Array;
  /** Per-feature label anchor (centroid of its largest part), 2 numbers each. */
  anchors: Float64Array;
  bounds: Bounds;
  /** Bounds of each state's features, keyed by state FIPS. */
  stateBounds: Record<string, Bounds>;
  /** Edges between features in the same state (county or district lines), keyed by state FIPS. */
  innerBorders: Record<string, Lines>;
  /** Edges between features in different states. */
  stateBorders: Lines;
  /** Edges with no neighbor: coastline, national outline, or the edge of a state detail file. */
  outline: Lines;
  /** Approximate memory footprint, for the cache budget. */
  bytes: number;
}
