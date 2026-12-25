import { useEffect, useState } from 'react';
import { rgba, type Color } from '../color.ts';
import type { ShapeSource } from '../geometry/source.ts';
import { useShapeSource } from '../geometry/useGeometry.ts';
import { useRegistration } from '../scene/context.tsx';
import type { MetroRegistration } from '../scene/registry.ts';
import type { MetroArea } from './data.ts';

export interface MetroDetailProps {
  /** Census urban area ids to include. Default: all of them. See `useMetroAreas`. */
  only?: readonly string[];
  /**
   * The built-up area. `'outline'` leaves the colors underneath readable.
   * `'fill'` tints them, so keep it for maps without data. Default `'outline'`.
   */
  urban?: 'outline' | 'fill' | false;
  highways?: boolean;
  suburbs?: boolean;
  neighborhoods?: boolean;
  /** How crowded names may get. Default `'balanced'`. */
  density?: MetroRegistration['density'];
  urbanColor?: Color;
  highwayColor?: Color;
  /** CSS colors for names, as on `<Cities>`. */
  color?: string;
  halo?: string;
  /** Pixels for suburbs. Main cities are larger and neighborhoods smaller. */
  fontSize?: number;
  /**
   * Credit the data's sources in the map's corner. The highways come from
   * OpenStreetMap, whose license requires credit, so show it nearby if you turn this off.
   */
  attribution?: boolean;
}

/**
 * Built-up areas, highways, suburbs and neighborhoods for large metros, shown
 * once the map is close enough. Loads only what is near the viewport.
 */
export function MetroDetail({ only, urban = 'outline', highways = true, suburbs = true, neighborhoods = true, density = 'balanced',
  urbanColor = '#162035', highwayColor = '#ffffff', color, halo, fontSize = 12, attribution = true }: MetroDetailProps) {
  useRegistration('MetroDetail', base => ({
    ...base, kind: 'metros', only, urban, highways, suburbs, neighborhoods, density, attribution, color, halo, fontSize,
    urbanColor: rgba(urbanColor), highwayColor: rgba(highwayColor), neighborhoodColor: color ?? '#e3e9f4',
  }), [only?.join(), urban, highways, suburbs, neighborhoods, density, attribution, color, halo, fontSize, String(urbanColor), String(highwayColor)]);
  return null;
}

/** Areas with local detail, largest first, for a menu or `northTilt`. Empty while loading. */
export function useMetroAreas(shapes?: ShapeSource): readonly MetroArea[] {
  const { metros } = useShapeSource(shapes);
  const [areas, setAreas] = useState<readonly MetroArea[]>(() => metros?.peekIndex()?.metros ?? []);
  useEffect(() => {
    let active = true;
    metros?.index().then(list => { if (active) setAreas(list.metros); }, () => {});
    return () => { active = false; };
  }, [metros]);
  return areas;
}
