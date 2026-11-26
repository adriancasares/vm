import type { Bounds, Geometry } from './geometry/types.ts';

/** Fits bounds (projected meters) into a viewport. Zoom is log2(pixels per meter), so it is strongly negative. */
export function fitBounds(bounds: Bounds, width: number, height: number, padding = 36) {
  const [x0, y0, x1, y1] = bounds;
  const scale = Math.min(
    Math.max(1, width - 2 * padding) / Math.max(1, x1 - x0),
    Math.max(1, height - 2 * padding) / Math.max(1, y1 - y0),
  );
  return { target: [(x0 + x1) / 2, (y0 + y1) / 2, 0] as [number, number, number], zoom: Math.log2(scale) };
}

/** Union of the bounds of features `ids` in `g`; undefined when none are present. */
export function boundsOf(g: Geometry, ids: Iterable<string>): Bounds | undefined {
  const wanted = new Set(ids);
  const b: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.ids.length; i++) {
    if (!wanted.has(g.ids[i])) continue;
    const fb = g.featureBounds;
    b[0] = Math.min(b[0], fb[i * 4]);
    b[1] = Math.min(b[1], fb[i * 4 + 1]);
    b[2] = Math.max(b[2], fb[i * 4 + 2]);
    b[3] = Math.max(b[3], fb[i * 4 + 3]);
  }
  return b[0] <= b[2] ? b : undefined;
}

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
