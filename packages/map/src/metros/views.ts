import { US_CITIES } from '../cities.ts';
import type { Bounds } from '../geometry/types.ts';

/** A fixed view of a dense metro area, for `<Map focus="new-york">`. */
export interface Metro {
  /** Lowercase and hyphenated, so it never reads as a state's postal code or FIPS. */
  id: string;
  name: string;
  /** Projected meters, like the map's shapes. */
  bounds: Bounds;
}

// Anchor cities (state FIPS and name in US_CITIES) and the margin around them
// in kilometers. The frame covers the anchors' box plus the margin, so it stays
// in step with the city list and the map's projection.
const spec: [id: string, name: string, anchors: [state: string, city: string][], margin: number][] = [
  ['new-york', 'New York City', [['36', 'New York'], ['34', 'Newark']], 20],
  ['los-angeles', 'Los Angeles', [['06', 'Los Angeles']], 45],
  ['bay-area', 'San Francisco Bay Area', [['06', 'San Francisco'], ['06', 'Oakland'], ['06', 'San Jose']], 12],
  ['san-diego', 'San Diego', [['06', 'San Diego']], 30],
  ['seattle', 'Seattle', [['53', 'Seattle'], ['53', 'Tacoma']], 20],
  ['phoenix', 'Phoenix', [['04', 'Phoenix']], 40],
  ['denver', 'Denver', [['08', 'Denver']], 30],
  ['dallas-fort-worth', 'Dallas–Fort Worth', [['48', 'Dallas'], ['48', 'Fort Worth']], 25],
  ['houston', 'Houston', [['48', 'Houston']], 45],
  ['austin', 'Austin', [['48', 'Austin']], 30],
  ['san-antonio', 'San Antonio', [['48', 'San Antonio']], 25],
  ['minneapolis', 'Minneapolis–St. Paul', [['27', 'Minneapolis'], ['27', 'St. Paul']], 25],
  ['chicago', 'Chicago', [['17', 'Chicago']], 35],
  ['detroit', 'Detroit', [['26', 'Detroit']], 35],
  ['atlanta', 'Atlanta', [['13', 'Atlanta']], 40],
  ['miami', 'Miami', [['12', 'Miami']], 40],
  ['washington', 'Washington', [['11', 'Washington']], 30],
  ['baltimore', 'Baltimore', [['24', 'Baltimore']], 25],
  ['philadelphia', 'Philadelphia', [['42', 'Philadelphia']], 30],
  ['boston', 'Boston', [['25', 'Boston']], 30],
];

export const METROS: readonly Metro[] = /* @__PURE__ */ spec.map(([id, name, anchors, margin]) => {
  const b: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [state, city] of anchors) {
    const c = US_CITIES.find(c => c.state === state && c.name === city);
    if (!c) throw new Error(`Metro ${id}: no city ${city} in state ${state}`);
    b[0] = Math.min(b[0], c.x); b[1] = Math.min(b[1], c.y);
    b[2] = Math.max(b[2], c.x); b[3] = Math.max(b[3], c.y);
  }
  const m = margin * 1000;
  return { id, name, bounds: [b[0] - m, b[1] - m, b[2] + m, b[3] + m] };
});

const byId = /* @__PURE__ */ new Map(METROS.map(m => [m.id, m]));

/** The metro with this id, if any. */
export const metroById = (id: string): Metro | undefined => byId.get(id);

/** Override a preset's frame for this map only. Bad bounds fall back to the preset. */
export function metroView(focus?: string, bounds?: Bounds): Metro | undefined {
  const preset = focus ? metroById(focus) : undefined;
  if (!preset || !bounds || !bounds.every(Number.isFinite)) return preset;
  const [x0, y0, x1, y1] = bounds;
  return x0 < x1 && y0 < y1 ? { ...preset, bounds } : preset;
}

/** States whose bounds overlap the metro's frame, from `Geometry.stateBounds`. */
export function metroStates(metro: Metro, stateBounds: Readonly<Record<string, Bounds>>): string[] {
  const [x0, y0, x1, y1] = metro.bounds;
  return Object.entries(stateBounds)
    .filter(([, [a0, b0, a1, b1]]) => a0 <= x1 && a1 >= x0 && b0 <= y1 && b1 >= y0)
    .map(([state]) => state)
    .sort();
}
