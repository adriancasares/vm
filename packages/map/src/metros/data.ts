import earcut from 'earcut';
import type { Bounds, Lines } from '../geometry/types.ts';

/** A place as `[name, state, x, y, spacing]`. See MetroPlace. */
type PackedPlace = [name: string, state: string, x: number, y: number, spacing: number];

/** One area's file. Lines are whole projected meters: a first point, then steps. */
export interface MetroFile {
  id: string;
  /** Polygons, each an outer ring and its holes. */
  urban: number[][][];
  /** The area's edge, smoothed and without its shoreline. */
  outline: number[][];
  /** The smoothed area itself, as polygons that reach the water. None is inside another. */
  focus: number[][][];
  roads: number[][];
  /** Interstates that go around a city, drawn heavier. */
  loops: number[][];
  places: PackedPlace[];
  neighborhoods: PackedPlace[];
}

/** An urban area with local detail. */
export interface MetroArea {
  /** 2020 Census urban area code. */
  id: string;
  name: string;
  population: number;
  /** Postal codes. */
  states: string[];
  /** The main city, as `[name, state, x, y]` in projected meters. */
  center: [name: string, state: string, x: number, y: number];
  bounds: Bounds;
}

export interface MetroIndex {
  version: 1;
  source: string;
  attribution: string;
  /** SPDX id. The highways make this an OpenStreetMap-derived database. */
  license: string;
  metros: MetroArea[];
}

export interface MetroPlace {
  name: string;
  state: string;
  x: number;
  y: number;
  /** Kilometers to the nearest place that outranks this one. Wider means shown sooner. */
  spacing: number;
}

export interface MetroShapes {
  id: string;
  rings: Lines;
  outline: Lines;
  /** The smoothed area, as polygons. */
  focus: Lines[];
  /** Filled urban area, in deck.gl's binary polygon layout. */
  positions: Float64Array;
  triangles: Uint32Array;
  startIndices: Uint32Array;
  roads: Lines;
  loops: Lines;
  places: MetroPlace[];
  neighborhoods: MetroPlace[];
  /** Approximate memory footprint, for the cache budget. */
  bytes: number;
}

function line(steps: readonly number[]): number[][] {
  const points: number[][] = [];
  let x = 0, y = 0;
  for (let i = 0; i < steps.length; i += 2) points.push([x += steps[i], y += steps[i + 1]]);
  return points;
}

/** Whether a point is inside a closed ring. */
export function inRing(ring: Lines[number], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const place = ([name, state, x, y, spacing]: PackedPlace): MetroPlace => ({ name, state, x, y, spacing });

/** Runs in the geometry worker where there is one. */
export function decodeMetro(file: MetroFile): MetroShapes {
  const rings: Lines = [], positions: number[] = [], triangles: number[] = [], starts = [0];
  for (const polygon of file.urban) {
    const flat: number[] = [], holes: number[] = [];
    for (const [i, steps] of polygon.entries()) {
      const ring = line(steps);
      rings.push(ring);
      if (i) holes.push(flat.length / 2);
      for (const [x, y] of ring) flat.push(x, y);
    }
    const offset = positions.length / 2;
    for (const t of earcut(flat, holes, 2)) triangles.push(t + offset);
    for (const n of flat) positions.push(n);
    starts.push(positions.length / 2);
  }
  const focus = file.focus.map(polygon => polygon.map(line));
  const outline = file.outline.map(line), roads = file.roads.map(line), loops = file.loops.map(line);
  const points = [rings, outline, ...focus, roads, loops].flat().reduce((n, l) => n + l.length, 0);
  return {
    id: file.id, rings, outline, focus, roads, loops,
    positions: new Float64Array(positions), triangles: new Uint32Array(triangles), startIndices: new Uint32Array(starts),
    places: file.places.map(place), neighborhoods: file.neighborhoods.map(place),
    bytes: 16 * positions.length / 2 + 4 * triangles.length + 50 * points + 150 * (file.places.length + file.neighborhoods.length),
  };
}
