import type { Bounds, Geometry } from './geometry/types.ts';

export interface Camera {
  /** Projected meters at the center of the viewport. */
  target: [number, number, number];
  /** log2(pixels per meter), so it is strongly negative. */
  zoom: number;
  /** Degrees the map is turned clockwise on screen. */
  tilt?: number;
}

export interface Size { width: number; height: number }

const RADIANS = Math.PI / 180;

/** Fits bounds (projected meters) into a viewport, after turning them by `tilt`. */
export function fitBounds(bounds: Bounds, width: number, height: number, padding = 36, tilt = 0): Camera {
  const [x0, y0, x1, y1] = bounds;
  const cos = Math.abs(Math.cos(tilt * RADIANS)), sin = Math.abs(Math.sin(tilt * RADIANS));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const scale = Math.min(
    Math.max(1, width - 2 * padding) / (w * cos + h * sin),
    Math.max(1, height - 2 * padding) / (w * sin + h * cos),
  );
  return { target: [(x0 + x1) / 2, (y0 + y1) / 2, 0], zoom: Math.log2(scale), ...(tilt && { tilt }) };
}

/** Projected meters to pixels from the viewport's top left. */
export function projector({ target, zoom, tilt = 0 }: Camera, { width, height }: Size) {
  const scale = 2 ** zoom;
  const cos = Math.cos(tilt * RADIANS) * scale, sin = Math.sin(tilt * RADIANS) * scale;
  return (x: number, y: number): [number, number] => {
    const dx = x - target[0], dy = y - target[1];
    return [width / 2 + dx * cos + dy * sin, height / 2 + dx * sin - dy * cos];
  };
}

/** A distance on screen (y down) in projected meters (y up). */
export function unproject({ zoom, tilt = 0 }: Camera, [x, y]: readonly [number, number]): [number, number] {
  const scale = 2 ** -zoom;
  const cos = Math.cos(tilt * RADIANS) * scale, sin = Math.sin(tilt * RADIANS) * scale;
  return [x * cos + y * sin, x * sin - y * cos];
}

/** SVG transform shared by the basemap and projected overlays. */
export function projectedTransform({ target: [x, y], zoom, tilt }: Camera, size: Size) {
  const scale = 2 ** zoom;
  return `translate(${size.width/2} ${size.height/2})${tilt ? ` rotate(${tilt})` : ''} scale(${scale} ${-scale}) translate(${-x} ${-y})`;
}

/**
 * WebGL's flat view can't turn, so its shapes turn around the origin instead.
 * The matrix only depends on the tilt and stays the same while panning.
 */
export function turned({ target: [x, y, z], zoom, tilt = 0 }: Camera) {
  if (!tilt) return { camera: { target: [x, y, z] as Camera['target'], zoom }, matrix: undefined };
  const cos = Math.cos(tilt * RADIANS), sin = Math.sin(tilt * RADIANS);
  return {
    camera: { target: [x * cos + y * sin, y * cos - x * sin, z] as Camera['target'], zoom },
    matrix: Float64Array.of(cos, -sin, 0, 0, sin, cos, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
  };
}

// Where the meridians of the lower 48's Albers projection meet, in projected
// meters. Alaska and Hawaii are insets with their own projections.
const APEX = 8_322_151;

/**
 * The tilt that points north up at a place on the map, about 13 for New York
 * and −13 for Los Angeles. Accepts a point or bounds in projected meters.
 */
export function northTilt(place: readonly [number, number] | Bounds): number {
  const [x, y] = place.length === 4 ? [(place[0] + place[2]) / 2, (place[1] + place[3]) / 2] : place;
  const inset = (x < -1_380_000 && y < -615_000) || (x < -815_000 && y < -905_000);
  if (inset) return 0;
  return Math.atan2(x, APEX - y) / RADIANS;
}

/** Move the tighter view's center along a straight line on screen. A linear
 * pan in projected meters would send edge states offscreen as scale grows. */
export function focusFrame(from: Camera, to: Camera, progress: number): Camera {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  const t = progress * progress * (3 - 2 * progress);
  const zoom = from.zoom + (to.zoom - from.zoom) * t;
  // Convert the remaining screen offset back to meters at this frame's zoom.
  // On zoom-out, use the same path in reverse.
  const pan = to.zoom >= from.zoom
    ? 1 - (1 - t) * 2 ** (from.zoom - zoom)
    : t * 2 ** (to.zoom - zoom);
  const x = from.target[0] + pan * (to.target[0] - from.target[0]);
  const y = from.target[1] + pan * (to.target[1] - from.target[1]);
  const turn = (from.tilt ?? 0) + ((to.tilt ?? 0) - (from.tilt ?? 0)) * t;
  return { target: [x, y, 0], zoom, ...(turn && { tilt: turn }) };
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
