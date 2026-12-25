import type { City } from '../cities.ts';
import type { Level } from '../geometry/types.ts';
import type { RGBA } from '../palette.ts';
import type { Values } from '../values.ts';
import type { MapEvent } from './events.ts';

/** One region in a scope: units at `level` whose ids are in `ids` (canonical). */
export interface RegionScope {
  level: Level;
  ids: ReadonlySet<string>;
}

/** Where a registration applies: inside every region listed (none = everywhere). */
export type Scope = readonly RegionScope[];

/** Position in the JSX tree, compared lexicographically; later paints over earlier. */
export type Order = readonly number[];

interface Base {
  key: string;
  scope: Scope;
  order: Order;
}

export interface FillRegistration extends Base {
  kind: 'fill';
  level: Level;
  values?: Values;
  /** Color for a value (NaN when the unit has none) and the unit's id. */
  paint: (value: number, id: string) => RGBA;
  pattern?: 'hatch';
  patternBackground: RGBA;
}

export interface BordersRegistration extends Base {
  kind: 'borders';
  level: Level;
  color: RGBA;
  width: number;
  /** Hidden below this zoom; 0 is the national view, each step doubles the scale. */
  minZoom: number;
  outline: boolean;
}

interface TextStyle {
  color?: string;
  halo?: string;
  fontSize: number;
  minZoom: number;
}

type Subtitle = string | number | null | undefined;

export interface LabelsRegistration extends Base, TextStyle {
  kind: 'labels';
  level: Level;
  text?: string | ((id: string, name: string) => string | null | undefined);
  subtitle?: Subtitle | Readonly<Record<string, Subtitle>> | ((id: string, name: string) => Subtitle);
}

export interface CitiesRegistration extends Base, TextStyle {
  kind: 'cities';
  cities: readonly City[];
  subtitle?: Subtitle | ((city: City) => Subtitle);
  national: boolean;
}

export interface RegionRegistration extends Base {
  kind: 'region';
  onClick?: (event: MapEvent) => void;
  onHover?: (event: MapEvent | undefined) => void;
}

export interface MetroRegistration extends Base {
  kind: 'metros';
  show: 'hover' | 'always';
  only?: readonly string[];
  urban: 'outline' | 'fill' | false;
  highways: boolean;
  suburbs: boolean;
  neighborhoods: boolean;
  density: 'minimal' | 'balanced' | 'detailed';
  attribution: boolean;
  urbanColor: RGBA;
  highwayColor: RGBA;
  color?: string;
  neighborhoodColor: string;
  halo?: string;
  fontSize: number;
}

export type Registration = FillRegistration | BordersRegistration | CitiesRegistration | LabelsRegistration | MetroRegistration | RegionRegistration;

export function compareOrder(a: Order, b: Order) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

const RANK: Record<Level, number> = { state: 1, cd: 2, county: 3 };

/** Higher is more specific: finer regions, then deeper nesting. National is 0. */
export const specificity = (scope: Scope) =>
  scope.reduce((s, r) => Math.max(s, RANK[r.level] * 16), 0) + scope.length;

/** Whether a unit lies in a region. Regions only match units at their own level or inside their states. */
function inRegion(r: RegionScope, level: Level, id: string, state: string) {
  if (r.level === 'state') return r.ids.has(state);
  return r.level === level && r.ids.has(id);
}

export const inScope = (scope: Scope, level: Level, id: string, state: string) =>
  scope.every(r => inRegion(r, level, id, state));

/** States a scope can touch, or undefined for everywhere. */
export function scopeStates(scope: Scope): Set<string> | undefined {
  let states: Set<string> | undefined;
  for (const r of scope) {
    const own = new Set(r.level === 'state' ? r.ids : [...r.ids].map(id => id.slice(0, 2)));
    states = states ? new Set([...states].filter(s => own.has(s))) : own;
  }
  return states;
}

/**
 * Registrations from layer and region components. Lives outside React state so a
 * map re-renders once per change instead of once per child.
 */
export class Registry {
  private entries = new Map<string, Registration>();
  private listeners = new Set<() => void>();
  private sorted: Registration[] | undefined;
  private version = 0;

  set(reg: Registration) {
    this.entries.set(reg.key, reg);
    this.changed();
  }

  delete(key: string) {
    if (this.entries.delete(key)) this.changed();
  }

  /** All registrations in tree order. Same array until something changes. */
  list(): Registration[] {
    return (this.sorted ??= [...this.entries.values()].sort((a, b) => compareOrder(a.order, b.order)));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;

  private changed() {
    this.sorted = undefined;
    this.version++;
    for (const l of this.listeners) l();
  }
}
