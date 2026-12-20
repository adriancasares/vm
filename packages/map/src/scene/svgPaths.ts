import type { Geometry, Lines } from '../geometry/types.ts';

// Keep paths independent of color and camera updates. Coordinates are projected
// meters, so tenths of a meter retain detail without long fractional strings.
const coord = (n: number) => Math.round(n * 10) / 10;
const polygons = new WeakMap<Geometry, string[]>();
const borders = new WeakMap<Lines, string>();

/** One even-odd path per feature, including islands and interior rings. */
export function featurePaths(g: Geometry): string[] {
  const cached = polygons.get(g);
  if (cached) return cached;
  const paths = g.ids.map(() => '');
  let ring = 0;
  for (let p = 0; p < g.polygonFeature.length; p++) {
    const f = g.polygonFeature[p];
    while (g.ringStarts[ring] < g.startIndices[p + 1]) {
      const start = g.ringStarts[ring++];
      let d = 'M';
      for (let i = start; i < g.ringStarts[ring]; i++) {
        d += `${coord(g.positions[2*i])},${coord(g.positions[2*i+1])} `;
      }
      paths[f] += d + 'Z';
    }
  }
  polygons.set(g, paths);
  return paths;
}

export function borderPath(lines: Lines): string {
  const cached = borders.get(lines);
  if (cached !== undefined) return cached;
  const d = lines.map(line => 'M' + line.map(([x, y]) => `${coord(x)},${coord(y)}`).join(' ')).join('');
  borders.set(lines, d);
  return d;
}
