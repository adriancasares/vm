import type { RGBA } from '../palette.ts';

/** Shared by both renderers. Pairs are pixel widths of a casing and the line on top of it. */
export const METRO = {
  /** Under the urban outline, which is dark. */
  light: [255, 255, 255, 120] as RGBA,
  /** Under highways, which are light, like the map's names. */
  dark: [22, 32, 53, 130] as RGBA,
  urban: [3, 1.4],
  road: [2.4, 1.1],
  loop: [3.4, 2],
  /** Share of the color's opacity used to tint an area. */
  fill: 0.22,
} as const;
