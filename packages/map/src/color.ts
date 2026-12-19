import { BANDS, css, partisan, rgb, type Band, type ColorInput, type Palette, type RGBA } from './palette.ts';

/** A color as CSS hex, RGB, or RGBA (0–255). */
export type Color = ColorInput | RGBA;

const parsed = new Map<string, RGBA>();
/** RGBA for any accepted color; hex strings are parsed once. */
export function rgba(color: Color): RGBA {
  if (typeof color !== 'string') return color.length === 4 ? [color[0], color[1], color[2], color[3]] : [color[0], color[1], color[2], 255];
  let c = parsed.get(color);
  if (!c) {
    c = [...rgb(color), 255];
    parsed.set(color, c);
  }
  return c;
}

/** Margin cutoffs between tilt | lean | likely | solid, as fractions of the vote. */
export type Cutoffs = readonly [lean: number, likely: number, solid: number];
export const DEFAULT_CUTOFFS: Cutoffs = [0.01, 0.05, 0.15];

/** A margin's band: an exact tie is neutral, then tilt below 1 point, lean below 5, likely below 15, else solid. */
export function marginBand(margin: number, cutoffs: Cutoffs = DEFAULT_CUTOFFS): Band | 'neutral' {
  const m = Math.abs(margin);
  if (m === 0) return 'neutral';
  const i = cutoffs.findIndex(c => m < c);
  return BANDS[i === -1 ? BANDS.length - 1 : i];
}

export interface MarginRule<H extends string = string> {
  palette: Palette<H>;
  /** Hue for positive margins, then negative. Default `['dem', 'rep']` (margin = dem − rep). */
  hues?: readonly [positive: H, negative: H];
  cutoffs?: Cutoffs;
}

/** value → color by the margin-to-band rule; NaN is the palette's `missing`. */
export function marginColor<H extends string>({ palette, hues = ['dem', 'rep'] as unknown as [H, H], cutoffs = DEFAULT_CUTOFFS }: MarginRule<H>) {
  const colors = new Map<string, RGBA>();
  const of = (hue: H | undefined, band: Band | 'neutral') => {
    const key = `${hue}:${band}`;
    let c = colors.get(key);
    if (!c) {
      c = [...(hue === undefined || band === 'neutral' ? palette.neutral : palette.band(hue, band)), 255];
      colors.set(key, c);
    }
    return c;
  };
  const missing: RGBA = [...palette.missing, 255];
  return (margin: number): RGBA => {
    if (Number.isNaN(margin)) return missing;
    return of(margin > 0 ? hues[0] : margin < 0 ? hues[1] : undefined, marginBand(margin, cutoffs));
  };
}

/** Labelled swatches for Fill's default margin rule, ordered from negative to positive. */
export function marginLegend({
  palette = partisan, hues = ['dem', 'rep'], cutoffs = DEFAULT_CUTOFFS,
  labels, showMissing = true,
}: Partial<MarginRule> & {
  /** Positive and negative party abbreviations, respectively. */
  labels?: readonly [string, string];
  showMissing?: boolean;
} = {}) {
  const [lean, likely, solid] = cutoffs.map(c => Number((100 * c).toFixed(8)));
  const ranges = [`<${lean}`, `${lean}–<${likely}`, `${likely}–<${solid}`, `${solid}+`];
  const swatches = (side: 0 | 1) => {
    const hue = hues[side];
    const label = labels?.[side] ?? (hue === 'dem' ? 'D' : hue === 'rep' ? 'R' : hue);
    return BANDS.map((band, i) => ({ label: `${label} ${ranges[i]}`, color: css(palette.band(hue, band)) }));
  };
  const entries = [
    ...swatches(1).reverse(),
    { label: 'Tie', color: css(palette.neutral) },
    ...swatches(0),
  ];
  if (showMissing) entries.push({ label: 'No data', color: css(palette.missing) });
  return { domain: entries.map(item => item.label), colors: entries.map(item => item.color) };
}
