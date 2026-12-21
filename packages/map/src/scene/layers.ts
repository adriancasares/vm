import { COORDINATE_SYSTEM, type Layer } from '@deck.gl/core';
import { FillStyleExtension } from '@deck.gl/extensions';
import { PathLayer, SolidPolygonLayer } from '@deck.gl/layers';
import type { BorderLayer, FillLayer } from './compile.ts';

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

/**
 * deck.gl layers for one map, bottom to top: fills, borders, water, then state
 * borders, which stay visible where a state line runs down a river. Ids come from
 * the compiled layers, so they stay stable and deck.gl matches them across renders.
 * Hidden borders leave the array (freeing GPU memory) rather than going invisible.
 */
export function deckLayers(fills: readonly FillLayer[], borders: readonly BorderLayer[], zoom: number, water: readonly FillLayer[] = []): Layer[] {
  const out: Layer[] = [];
  for (const f of fills) {
    const props = {
      ...common,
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
  const lines = (b: BorderLayer) => {
    if (zoom < b.reg.minZoom || !b.lines.length) return;
    out.push(new PathLayer<number[][]>({
      ...common,
      id: b.id,
      data: b.lines,
      getPath: d => d as never,
      getColor: b.reg.color,
      getWidth: b.reg.width,
      widthUnits: 'pixels',
      jointRounded: true,
      pickable: false,
    }));
  };
  for (const b of borders) if (b.reg.level !== 'state') lines(b);
  for (const w of water) {
    out.push(new SolidPolygonLayer({
      ...common,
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
