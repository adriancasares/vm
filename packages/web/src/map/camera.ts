import type { Bounds } from './types';

/** Fits bounds (projected meters) into a viewport. Zoom is log2(pixels per meter), so it is strongly negative. */
export function fitBounds(bounds: Bounds, width: number, height: number, padding = 36) {
  const [x0, y0, x1, y1] = bounds;
  const scale = Math.min(Math.max(1, width - 2 * padding) / Math.max(1, x1 - x0), Math.max(1, height - 2 * padding) / Math.max(1, y1 - y0));
  return { target: [(x0 + x1) / 2, (y0 + y1) / 2, 0] as [number, number, number], zoom: Math.log2(scale) };
}

