import type { RGBA } from '../palette.ts';

/** Shared by both renderers. Widths in pixels. */
export const METRO = {
  outline: 1.2,
  /** Under the outline where nothing dims, to tell it from a highway. */
  casing: { color: [255, 255, 255, 130] as RGBA, width: 3.4 },
  road: 1.1,
  loop: 2,
  /** Share of the color's opacity used to tint an area. */
  fill: 0.22,
  /** How far everything outside a revealed area fades toward the page. */
  dim: 0.62,
  dimNames: 0.6,
} as const;
