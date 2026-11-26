/** Default color range: margins beyond ±MAX_MARGIN get the darkest color. */
const MAX_MARGIN = 0.5;
/** How far the range follows the data (0 = fixed at MAX_MARGIN, 1 = fully data-driven). */
const RELATIVE = 0.5;
/**
 * Margin → ramp position is |margin / MAX_MARGIN| ^ CURVE. Below 1 it front-loads the ramp,
 * so a 2-point race already reads as a tilt instead of fading into the toss-up gray.
 */
const CURVE = 0.55;
const STEPS = 256;
type RGB = [number, number, number];
export const MISSING: RGB = [214, 211, 204];
/** Toss-up gray at the center of the scale, like a ratings map. */
const TOSSUP: RGB = [188, 186, 178];
// Ramp stops from toss-up outward: tilt, lean, likely, solid.
const DEM_RAMP: RGB[] = [TOSSUP, [158, 180, 218], [105, 141, 204], [53, 98, 170], [24, 58, 117]];
const REP_RAMP: RGB[] = [TOSSUP, [228, 163, 154], [214, 110, 100], [184, 62, 55], [146, 42, 38]];
export const DEM: RGB = DEM_RAMP[3];
export const REP: RGB = REP_RAMP[3];
const TIE: RGB = TOSSUP;
const PAPER: RGB = [247, 246, 242];
/** Base fill under vote-lead circles. */
export const VOLUME_BASE: RGB = [226, 224, 217];
/** How far unflipped units fade toward the page color when flips are highlighted. */
const UNFLIPPED_FADE = 0.8;

// Interpolate in OKLab so the ramps stay perceptually even (no muddy midpoints).
const toLinear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c: number) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
function toLab([r8, g8, b8]: RGB): RGB {
  const [r, g, b] = [toLinear(r8), toLinear(g8), toLinear(b8)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, A, B]: RGB): RGB {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
function ramp(stops: RGB[], t: number): RGB {
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const [a, b] = [toLab(stops[i]), toLab(stops[i + 1])];
  const f = x - i;
  return fromLab([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

// Precomputed lookup tables over ramp position: margin → RGB in O(1).
const DEM_LUT = new Uint8Array(STEPS * 3);
const REP_LUT = new Uint8Array(STEPS * 3);
for (let i = 0; i < STEPS; i++) {
  DEM_LUT.set(ramp(DEM_RAMP, i / (STEPS - 1)), i * 3);
  REP_LUT.set(ramp(REP_RAMP, i / (STEPS - 1)), i * 3);
}

/** 'volume' and 'swing' draw shapes neutral; the map adds circles or arrows on top. */
export type ColorScale = 'margin' | 'winner' | 'volume' | 'swing';

/**
 * Color range for a set of margins: the 90th-percentile |margin|, blended with the default
 * so the scale is only slightly relative, rounded up to 5 points so the legend reads cleanly.
 */
export function marginRange(margins: Float64Array): number {
  const abs = Array.from(margins, Math.abs).filter(m => !Number.isNaN(m)).sort((a, b) => a - b);
  if (!abs.length) return MAX_MARGIN;
  const p90 = abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.9))];
  const blended = MAX_MARGIN + (p90 - MAX_MARGIN) * RELATIVE;
  return Math.min(0.8, Math.max(0.2, Math.ceil(blended * 20) / 20));
}

function marginRGB(margin: number, max = MAX_MARGIN): RGB {
  const t = Math.min(1, Math.abs(margin) / max) ** CURVE;
  const lut = margin >= 0 ? DEM_LUT : REP_LUT;
  const j = Math.round(t * (STEPS - 1)) * 3;
  return [lut[j], lut[j + 1], lut[j + 2]];
}

function winnerRGB(margin: number): RGB {
  return margin > 0 ? DEM : margin < 0 ? REP : TIE;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] * (1 - t) + b[0] * t),
  Math.round(a[1] * (1 - t) + b[1] * t),
  Math.round(a[2] * (1 - t) + b[2] * t),
];

export interface PaintOptions {
  scale: ColorScale;
  /**
   * Highlight flips: flipped units (`flips[i]` ≠ 0) draw in solid winner colors,
   * since flips are close races that margin colors would render pale; others fade out.
   * Units whose comparison margin is NaN (no earlier data) are drawn as missing.
   */
  flips?: { flips: Int8Array; compareMargins: Float64Array };
  /** Margin that maps to the darkest color; see marginRange(). */
  maxMargin?: number;
}

/** Margins ((dem − rep) / total) → RGBA buffer aligned to the geography index. Reuses `out` when it fits. */
export function paint(margins: Float64Array, options: PaintOptions, out?: Uint8Array): Uint8Array {
  const colors = out && out.length === margins.length * 4 ? out : new Uint8Array(margins.length * 4);
  const max = options.maxMargin ?? MAX_MARGIN;
  const scale = options.scale === 'winner' ? winnerRGB : options.scale === 'volume' || options.scale === 'swing' ? () => VOLUME_BASE : (m: number) => marginRGB(m, max);
  for (let i = 0; i < margins.length; i++) {
    let rgb: RGB;
    if (Number.isNaN(margins[i])) rgb = MISSING;
    else if (!options.flips) rgb = scale(margins[i]);
    else if (Number.isNaN(options.flips.compareMargins[i])) rgb = MISSING;
    else if (options.flips.flips[i] !== 0) rgb = winnerRGB(margins[i]);
    else rgb = mix(scale(margins[i]), PAPER, UNFLIPPED_FADE);
    colors.set(rgb, i * 4);
    colors[i * 4 + 3] = 255;
  }
  return colors;
}

/** Color for unit `index` from a paint() buffer; gray when out of range. */
export function colorAt(colors: Uint8Array, index: number, alpha = 255): [number, number, number, number] {
  if (index < 0 || index * 4 >= colors.length) return [...MISSING, alpha];
  return [colors[index * 4], colors[index * 4 + 1], colors[index * 4 + 2], alpha];
}

export const css = (rgb: RGB) => `rgb(${rgb.join(',')})`;
export const fadedCss = (rgb: RGB) => css(mix(rgb, PAPER, UNFLIPPED_FADE));

/** CSS gradient matching the margin scale from R +max to D +max, for the legend. */
export function marginGradientCss(max = MAX_MARGIN, stops = 21) {
  const colors = Array.from({ length: stops }, (_, i) => css(marginRGB(-max + (2 * max * i) / (stops - 1), max)));
  return `linear-gradient(90deg, ${colors.join(', ')})`;
}
