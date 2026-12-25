import { COORDINATE_SYSTEM, type Layer } from '@deck.gl/core';
import { FillStyleExtension } from '@deck.gl/extensions';
import { PathLayer, SolidPolygonLayer } from '@deck.gl/layers';
import type { Lines } from '../geometry/types.ts';
import type { MetroShapes } from '../metros/data.ts';
import { METRO } from '../metros/style.ts';
import type { MetroLayers } from './renderer.ts';
import type { RGBA } from '../palette.ts';
import type { BorderGroup, BorderLayer, FillLayer } from './compile.ts';

// Shapes are pre-projected Albers USA in meters, y pointing north.
const common = { coordinateSystem: COORDINATE_SYSTEM.CARTESIAN, parameters: { depthCompare: 'always' as const } };

// Configuration only; safe to share across maps.
const hatch = new FillStyleExtension({ pattern: true, proceduralPattern: true });
const PATTERNS = { hatch: { type: 'hatch', angle: 45, strokeWidth: 2.5, gap: 3 } } as const;

// A number per buffer for updateTriggers: deck.gl recomputes colors when it changes and leaves positions alone.
const versions = new WeakMap<object, number>();
let nextVersion = 0;
function versionOf(buffer: object) {
  let v = versions.get(buffer);
  if (v === undefined) versions.set(buffer, (v = ++nextVersion));
  return v;
}

type ObjectInfo = { index: number; target: number[] };
const fromBuffer = (buffer: Uint8Array) => (_: unknown, { index, target }: ObjectInfo) => {
  const i = index * 4;
  target[0] = buffer[i];
  target[1] = buffer[i + 1];
  target[2] = buffer[i + 2];
  target[3] = buffer[i + 3];
  return target as [number, number, number, number];
};

const flat = new WeakMap<readonly BorderGroup[], { data: Lines; keys: string[] }>();
/** One path list per set of groups, so swapping a state's detail only recolors lines. */
function flatten(groups: readonly BorderGroup[]) {
  let paths = flat.get(groups);
  if (!paths) {
    paths = { data: groups.flatMap(g => g.lines), keys: groups.flatMap(g => g.lines.map(() => g.key)) };
    flat.set(groups, paths);
  }
  return paths;
}

/**
 * deck.gl layers for one map, bottom to top: fills, borders, water, then state
 * borders, which stay visible where a state line runs down a river. Ids come from
 * the compiled layers, so they stay stable and deck.gl matches them across renders.
 * `matrix` turns a tilted map.
 */
export function deckLayers(fills: readonly FillLayer[], borders: readonly BorderLayer[], water: readonly FillLayer[] = [], matrix?: Float64Array): Layer[] {
  const out: Layer[] = [];
  const base = matrix ? { ...common, modelMatrix: matrix } : common;
  for (const f of fills) {
    const props = {
      ...base,
      id: f.id,
      data: f.mesh.data as never,
      positionFormat: 'XY' as const,
      _normalize: false,
      pickable: true,
      getFillColor: fromBuffer(f.colors) as never,
    };
    if (!f.backgrounds) {
      out.push(new SolidPolygonLayer({ ...props, updateTriggers: { getFillColor: versionOf(f.colors) } }));
      continue;
    }
    out.push(new SolidPolygonLayer({
      ...props,
      extensions: [hatch],
      fillPatternMapping: PATTERNS,
      fillPatternMask: true,
      fillPatternSizeUnits: 'pixels',
      getFillPattern: () => 'hatch',
      getFillPatternScale: 1,
      getFillPatternBackgroundColor: fromBuffer(f.backgrounds) as never,
      updateTriggers: { getFillColor: versionOf(f.colors), getFillPatternBackgroundColor: versionOf(f.backgrounds) },
    } as never));
  }
  const lines = ({ id, reg, groups, hidden, detail }: BorderLayer) => {
    const props = {
      ...base, getPath: ((d: unknown) => d) as never, getWidth: reg.width, widthUnits: 'pixels' as const, jointRounded: true, pickable: false,
    };
    const { data, keys } = flatten(groups);
    if (data.length) out.push(new PathLayer<number[][]>({
      ...props, id, data,
      getColor: (_, { index }) => (hidden.has(keys[index]) ? [0, 0, 0, 0] : reg.color),
      updateTriggers: { getColor: [...hidden, reg.color].join() },
    }));
    for (const g of detail) if (g.lines.length) {
      out.push(new PathLayer<number[][]>({ ...props, id: `${id}-${g.key}`, data: g.lines, getColor: reg.color }));
    }
  };
  for (const b of borders) if (b.reg.level !== 'state') lines(b);
  for (const w of water) {
    out.push(new SolidPolygonLayer({
      ...base,
      id: w.id,
      data: w.mesh.data as never,
      positionFormat: 'XY' as const,
      _normalize: false,
      pickable: false,
      getFillColor: fromBuffer(w.colors) as never,
      updateTriggers: { getFillColor: versionOf(w.colors) },
    }));
  }
  for (const b of borders) if (b.reg.level === 'state') lines(b);
  return out;
}

const highways = new WeakMap<MetroShapes, { data: Lines; roads: number }>();

/** Separate layers per area, so loading one leaves the others' buffers alone. */
export function metroLayers({ id, metros, reg, opacity }: MetroLayers, matrix?: Float64Array): Layer[] {
  const base = { ...common, ...(matrix && { modelMatrix: matrix }), opacity, pickable: false };
  return metros.flatMap(({ area, shapes }) => {
    const out: Layer[] = [];
    const line = (part: string, data: Lines, color: RGBA, width: number | ((index: number) => number)) => data.length && out.push(new PathLayer<number[][]>({
      ...base, id: `${id}-${area.id}-${part}`, data, getPath: ((d: unknown) => d) as never, getColor: color,
      getWidth: typeof width === 'number' ? width : (_, { index }) => width(index),
      widthUnits: 'pixels', jointRounded: true, capRounded: true,
      updateTriggers: { getColor: color.join() },
    }));
    if (reg.urban === 'fill' && shapes.triangles.length) {
      const [r, g, b, a] = reg.urbanColor;
      out.push(new SolidPolygonLayer({
        ...base, id: `${id}-${area.id}-urban`, positionFormat: 'XY', _normalize: false,
        data: { length: shapes.startIndices.length - 1, startIndices: shapes.startIndices, attributes: {
          getPolygon: { value: shapes.positions, size: 2 }, indices: { value: shapes.triangles, size: 1 },
        } } as never,
        getFillColor: [r, g, b, a * METRO.fill],
      }));
    }
    if (reg.urban === 'outline') {
      line('urban-casing', shapes.outline, METRO.light, METRO.urban[0]);
      line('urban', shapes.outline, reg.urbanColor, METRO.urban[1]);
    }
    if (reg.highways) {
      let paths = highways.get(shapes);
      if (!paths) highways.set(shapes, (paths = { data: [...shapes.roads, ...shapes.loops], roads: shapes.roads.length }));
      const { data, roads } = paths;
      line('road-casing', data, METRO.dark, i => (i < roads ? METRO.road : METRO.loop)[0]);
      line('road', data, reg.highwayColor, i => (i < roads ? METRO.road : METRO.loop)[1]);
    }
    return out;
  });
}
