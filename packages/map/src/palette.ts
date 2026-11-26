/**
 * Palettes define colors only. Each hue has four named stops, tilt → solid, and
 * any position between them is an OKLab blend (a continuous band). How a margin
 * or probability maps onto a band is up to the scale, not the palette.
 */

export const BANDS = ['tilt', 'lean', 'likely', 'solid'] as const;
export type Band = (typeof BANDS)[number];

export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

/** A color as CSS hex (`'#3562aa'`) or RGB. */
export type ColorInput = string | RGB;

export interface PaletteSpec<H extends string = string> {
  /** Toss-up / tie: no hue. */
  neutral: ColorInput;
  /** No data. */
  missing: ColorInput;
  hues: Record<H, Record<Band, ColorInput>>;
}

export interface Palette<H extends string = string> {
  readonly hues: readonly H[];
  readonly neutral: RGB;
  readonly missing: RGB;
  /** The color of one named stop. */
  band(hue: H, band: Band): RGB;
  /** Position on a hue's band: 0 = tilt, 1/3 = lean, 2/3 = likely, 1 = solid. Clamped. */
  at(hue: H, t: number): RGB;
  css(hue: H, t: number): string;
  /** 256 × RGB lookup table over the band (tilt → solid), for per-unit color buffers. */
  lut(hue: H): Uint8Array;
}

export const LUT_STEPS = 256;

// sRGB ⇄ OKLab, so blends stay perceptually even (no muddy midpoints).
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

/** Parse `#rgb`, `#rrggbb` or an RGB triple. */
export function rgb(color: ColorInput): RGB {
  if (typeof color !== 'string') return [color[0], color[1], color[2]];
  const hex = color.replace(/^#/, '');
  const full = hex.length === 3 ? [...hex].map(c => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`Unsupported color "${color}"; use #rrggbb.`);
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as RGB;
}

export const css = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;

/** Blend in OKLab; `t` in [0, 1]. */
export function mix(a: RGB, b: RGB, t: number): RGB {
  const [x, y] = [toLab(a), toLab(b)];
  return fromLab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

export function definePalette<H extends string>(spec: PaletteSpec<H>): Palette<H> {
  const hues = Object.keys(spec.hues) as H[];
  const stops = {} as Record<H, RGB[]>;
  for (const h of hues) stops[h] = BANDS.map(b => rgb(spec.hues[h][b]));
  const luts = new Map<H, Uint8Array>();

  const stopsOf = (hue: H) => {
    const s = stops[hue];
    if (!s) throw new Error(`Palette has no hue "${hue}" (has ${hues.join(', ')}).`);
    return s;
  };
  const at = (hue: H, t: number): RGB => {
    const s = stopsOf(hue);
    const x = Math.min(1, Math.max(0, Number.isNaN(t) ? 0 : t)) * (s.length - 1);
    const i = Math.min(s.length - 2, Math.floor(x));
    return mix(s[i], s[i + 1], x - i);
  };

  return {
    hues,
    neutral: rgb(spec.neutral),
    missing: rgb(spec.missing),
    band: (hue, band) => [...stopsOf(hue)[BANDS.indexOf(band)]] as RGB,
    at,
    css: (hue, t) => css(at(hue, t)),
    lut(hue) {
      let lut = luts.get(hue);
      if (!lut) {
        lut = new Uint8Array(LUT_STEPS * 3);
        for (let i = 0; i < LUT_STEPS; i++) lut.set(at(hue, i / (LUT_STEPS - 1)), i * 3);
        luts.set(hue, lut);
      }
      return lut;
    },
  };
}

/**
 * Default palette. Lean → solid for dem/rep are `nov25`'s ramp; tilt is halfway from its
 * tilt toward the toss-up gray, matching how `nov25` drew close races. Other hues step
 * lightness like dem, at their own hue.
 */
export const partisan = definePalette({
  neutral: '#bcbab2',
  missing: '#d6d3cc',
  hues: {
    dem: { tilt: '#adb7c7', lean: '#698dcc', likely: '#3562aa', solid: '#183a75' },
    rep: { tilt: '#d1afa6', lean: '#d66e64', likely: '#b83e37', solid: '#922a26' },
    ind: { tilt: '#bcb2c2', lean: '#9c7cc0', likely: '#744e9c', solid: '#4b2a6a' },
    lib: { tilt: '#d1c5a0', lean: '#d9b44a', likely: '#b88a12', solid: '#8a6400' },
    grn: { tilt: '#abbca9', lean: '#5c9f6b', likely: '#1b773a', solid: '#004c1a' },
  },
});
