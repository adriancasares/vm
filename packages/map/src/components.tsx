import { useContext, useMemo, useRef, type ReactNode } from 'react';
import { US_CITIES, type City } from './cities.ts';
import { marginColor, rgba, type Color, type Cutoffs } from './color.ts';
import { warn } from './dev.ts';
import type { Level } from './geometry/types.ts';
import type { Palette, RGBA } from './palette.ts';
import type { MapEvent } from './scene/events.ts';
import { MapContext, Ordered, ScopeContext, useMapContext, useRegistration } from './scene/context.tsx';
import type { CitiesRegistration, LabelsRegistration, RegionScope } from './scene/registry.ts';
import { canonicalId, isArrayValues, sameValues, type Values } from './values.ts';

export interface FillProps {
  /** Shapes to fill. Defaults to the map's `geography`. */
  level?: Level;
  values?: Values;
  /**
   * A constant color, or one per unit from its value (NaN when it has none) and id.
   * Without it, values are margins (dem − rep) colored by `palette`'s bands.
   */
  color?: Color | ((value: number, id: string) => Color | null | undefined);
  /** Defaults to the map's palette. */
  palette?: Palette;
  /** Hues for positive and negative margins. Default `['dem', 'rep']`. */
  hues?: readonly [positive: string, negative: string];
  /** Margins where lean, likely and solid start. Default 1, 5 and 15 points. */
  cutoffs?: Cutoffs;
  /** Units without a value. Defaults to the palette's `missing`. */
  missing?: Color;
  /** Draw the color as diagonal lines over `patternBackground`. */
  pattern?: 'hatch';
  patternBackground?: Color;
}

/**
 * Keeps the previous `values` when new ones have the same contents, so the map
 * doesn't recolor. Warns in development when an array is rebuilt every render.
 */
function useStableValues(values: Values | undefined): Values | undefined {
  const state = useRef({ values, streak: 0 });
  const s = state.current;
  if (values !== s.values) {
    if (sameValues(values, s.values)) {
      if (values && isArrayValues(values) && ++s.streak >= 3) {
        warn('<Fill> got a new values array with the same contents on several renders in a row. Memoize it (useMemo) or keep it outside the component.');
      }
      return s.values;
    }
    state.current = { values, streak: 0 };
  }
  return values;
}

export function Fill({ level, values, color, palette, hues, cutoffs, missing, pattern, patternBackground = '#f7f6f2' }: FillProps) {
  const ctx = useMapContext('Fill');
  const stable = useStableValues(values);
  const pal = palette ?? ctx.palette;
  // Inline arrays and constant colors are compared by content, not identity.
  const colorKey = typeof color === 'function' ? color : String(color);
  const huesKey = hues?.join();
  const cutoffsKey = cutoffs?.join();
  const paint = useMemo(() => {
    const missingColor: RGBA = missing ? rgba(missing) : [...pal.missing, 255];
    if (color !== undefined && typeof color !== 'function') {
      const c = rgba(color);
      return () => c;
    }
    if (typeof color === 'function') {
      return (v: number, id: string) => {
        const c = color(v, id);
        return c == null ? missingColor : rgba(c);
      };
    }
    const rule = marginColor({ palette: pal, hues, cutoffs });
    return (v: number) => (Number.isNaN(v) ? missingColor : rule(v));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorKey, pal, huesKey, cutoffsKey, missing && String(missing)]);
  const resolvedLevel = level ?? ctx.geography;
  const background = String(patternBackground);
  useRegistration('Fill', base => ({
    ...base, kind: 'fill', level: resolvedLevel, values: stable, paint, pattern, patternBackground: rgba(patternBackground),
  }), [resolvedLevel, stable, paint, pattern, background]);
  return null;
}

export interface BordersProps {
  /** Edges between units at this level. Defaults to the map's `geography`. */
  level?: Level;
  color?: Color;
  /** Pixels. */
  width?: number;
  /** Hide below this zoom: 0 is the national view, 1 twice as close, and so on. */
  minZoom?: number;
  /** Also draw the coastline and national outline (national borders only). */
  outline?: boolean;
}

/**
 * Lines between units. Nationally, every edge at `level`; inside a region, the
 * outline of the region's own units (`<State id="GA"><Borders level="state"/>`)
 * or the lines within its states (`<State id="TX"><Borders level="county"/>`).
 */
export function Borders({ level, color = '#ffffff', width = 1, minZoom = -Infinity, outline = false }: BordersProps) {
  const ctx = useMapContext('Borders');
  const resolvedLevel = level ?? ctx.geography;
  const colorKey = String(color);
  useRegistration('Borders', base => ({
    ...base, kind: 'borders', level: resolvedLevel, color: rgba(color), width, minZoom, outline,
  }), [resolvedLevel, colorKey, width, minZoom, outline]);
  return null;
}

export interface LabelsProps {
  /** Defaults to the map's geography. */
  level?: Level;
  /** Default: adaptive state abbreviations or feature names. Return null to omit a unit. */
  text?: LabelsRegistration['text'];
  /** Smaller line below the label. Accepts a number, formatted string, ID-keyed record or formatter. */
  subtitle?: LabelsRegistration['subtitle'];
  /** CSS colors for the text and its outline. Defaults to white with a thin navy outline. */
  color?: string;
  halo?: string;
  /** Pixels, independent of zoom. */
  fontSize?: number;
  minZoom?: number;
}

export function Labels({ level, text, subtitle, color, halo, fontSize = 12, minZoom = 0 }: LabelsProps) {
  const ctx = useMapContext('Labels');
  const resolvedLevel = level ?? ctx.geography;
  useRegistration('Labels', base => ({
    ...base, kind: 'labels', level: resolvedLevel, text, subtitle, color, halo, fontSize, minZoom,
  }), [resolvedLevel, text, subtitle, color, halo, fontSize, minZoom]);
  return null;
}

export interface CitiesProps extends Pick<LabelsProps, 'color' | 'halo' | 'fontSize' | 'minZoom'> {
  /** Also show cities marked national while no state is focused. */
  national?: boolean;
  /** Replaces the built-in selection. Earlier entries have priority when crowded. */
  cities?: readonly City[];
  /** Smaller line below each city name. */
  subtitle?: CitiesRegistration['subtitle'];
}

/** Dots and place names in the focused state. No additional shape files. */
export function Cities({ cities = US_CITIES, national = false, subtitle, color, halo, fontSize = 12.5, minZoom = 0 }: CitiesProps) {
  useRegistration('Cities', base => ({
    ...base, kind: 'cities', cities, national, subtitle, color, halo, fontSize, minZoom,
  }), [cities, national, subtitle, color, halo, fontSize, minZoom]);
  return null;
}

export interface RegionProps {
  /** Unit ids at `level`; states accept FIPS or postal codes, districts `'4807'` or `'TX-07'`. */
  ids: string | Iterable<string>;
  level?: Level;
  /** Shorthand for a first `<Fill color={fill} />`. */
  fill?: Color;
  /** Label at the region's own level. */
  label?: string;
  /** A second line below the custom or default label. */
  subtitle?: string | number;
  /** Fires before the map's handler for units in the region. */
  onClick?: (event: MapEvent) => void;
  /** With the unit under the pointer, or undefined when the pointer leaves the region. */
  onHover?: (event: MapEvent | undefined) => void;
  children?: ReactNode;
}

/**
 * Limits the layers inside it to some units. Renders nothing itself; the map
 * compiles all regions at a level into the same few layers.
 */
export function Region({ ids, level = 'state', fill, label, subtitle, onClick, onHover, children }: RegionProps) {
  const parent = useContext(ScopeContext);
  const list = typeof ids === 'string' ? [ids] : [...ids];
  const key = list.map(id => canonicalId(level, id)).sort().join();
  const scope = useMemo(() => {
    const region: RegionScope = { level, ids: new Set(key ? key.split(',') : []) };
    if (level === 'state') for (const id of region.ids) if (!/^\d\d$/.test(id)) warn(`Unknown state "${id}" in <Region>.`);
    return [...parent, region];
  }, [parent, level, key]);
  return (
    <ScopeContext.Provider value={scope}>
      <Ordered>
        {(onClick || onHover) && <RegionEvents onClick={onClick} onHover={onHover} />}
        {fill !== undefined && <Fill color={fill} />}
        {(label !== undefined || subtitle !== undefined) && <Labels level={level} text={label} subtitle={subtitle} />}
        {children}
      </Ordered>
    </ScopeContext.Provider>
  );
}

function RegionEvents({ onClick, onHover }: Pick<RegionProps, 'onClick' | 'onHover'>) {
  // Handlers change identity every render; read them through a ref instead of re-registering.
  const handlers = useRef({ onClick, onHover });
  handlers.current = { onClick, onHover };
  useRegistration('Region', base => ({
    ...base, kind: 'region',
    onClick: e => handlers.current.onClick?.(e),
    onHover: e => handlers.current.onHover?.(e),
  }), []);
  return null;
}

type One = Omit<RegionProps, 'ids' | 'level'> & { id: string };

/** A state, by FIPS (`'48'`) or postal code (`'TX'`). */
export const State = ({ id, ...rest }: One) => <Region ids={id} level="state" {...rest} />;
/** A congressional district: `'4807'` or `'TX-07'` (`'AK-AL'` for at-large). */
export const District = ({ id, ...rest }: One) => <Region ids={id} level="cd" {...rest} />;
/** A county, by FIPS. */
export const County = ({ id, ...rest }: One) => <Region ids={id} level="county" {...rest} />;

/**
 * The map's focus (state FIPS or metro id), and a setter that takes FIPS, a
 * postal code or a metro id; undefined for national.
 */
export function useMapFocus(): [focus: string | undefined, setFocus: (focus: string | undefined) => void] {
  const ctx = useContext(MapContext);
  if (!ctx) throw new Error('useMapFocus() must be used inside a <Map>.');
  return [ctx.focus, ctx.setFocus];
}

/** A region that follows the map's focus (a metro's states); renders nothing while the map is national. */
export function Focused({ children }: { children?: ReactNode }) {
  const ctx = useContext(MapContext);
  if (!ctx) throw new Error('<Focused> must be inside a <Map>.');
  return ctx.focusStates?.size ? <Region ids={ctx.focusStates}>{children}</Region> : null;
}
