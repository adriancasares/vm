import type { Topology } from 'topojson-specification';
import { decodeGeometry } from '../geometry/decode.ts';
import { featureRings } from '../scene/mesh.ts';
import type { Bounds } from '../geometry/types.ts';

export interface StateSnapshot {
  viewBox: string;
  paths: { id: string; d: string; viewBox: string }[];
}

/** Publish-time only. Keep the projected aspect ratio and flip north-up meters
 * into SVG's y-down coordinates. Relative integer segments compress well. */
export function stateSnapshot(topology: Topology, object = 'states'): StateSnapshot {
  const g = decodeGeometry({ topology, object, level: 'state' });
  const [left, , right, top] = g.bounds;
  const scale = 10000 / (right - left);
  const x = (value: number) => Math.round((value - left) * scale);
  const y = (value: number) => Math.round((top - value) * scale);
  const box = ([x0, y0, x1, y1]: Bounds) =>
    [x(x0), y(y1), x(x1) - x(x0), y(y0) - y(y1)].join(' ');

  const paths = g.ids.map((id, index) => {
    const d = featureRings(g, [index]).map(ring => {
      // featureRings repeats the first vertex at the end. Z closes the path.
      let path = 'M' + x(ring[0][0]) + ' ' + y(ring[0][1]);
      for (let i = 1; i < ring.length - 1; i++) {
        const dx = x(ring[i][0]) - x(ring[i - 1][0]);
        const dy = y(ring[i][1]) - y(ring[i - 1][1]);
        path += (i === 1 ? 'l' : ' ') + dx + (dy < 0 ? '' : ' ') + dy;
      }
      return path + 'Z';
    }).join('');
    return { id, d, viewBox: box(g.stateBounds[id]) };
  });
  return { viewBox: box(g.bounds), paths };
}
