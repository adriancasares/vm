import type { Geography } from './geography.ts';
import type { ElectionRef } from './manifest.ts';
import { ResultSet, VOTE_COLUMNS, type VoteColumn } from './results.ts';

/** Limits a swing to some states, by postal code or FIPS. Omit for nationwide. */
interface Scoped {
  states?: string[];
}

/** Shift every unit's margin by `margin` points (positive = toward Democrats). */
export interface UniformSwing extends Scoped {
  type: 'uniform';
  margin: number;
}

/** Scale each party's vote by a percentage, e.g. `{ dem: -5 }` = 5% fewer Democratic votes. */
export interface TurnoutSwing extends Scoped {
  type: 'turnout';
  dem?: number;
  rep?: number;
  other?: number;
}

export type Swing = UniformSwing | TurnoutSwing;

/** A projection: a base election plus swings applied in order. Plain JSON. */
export interface Scenario {
  base: ElectionRef;
  swings: Swing[];
}

type Columns = Record<VoteColumn, Float64Array>;
type SwingFn<S extends Swing> = (cols: Columns, swing: S, inScope: (i: number) => boolean) => void;

const applyUniform: SwingFn<UniformSwing> = (c, s, inScope) => {
  const m = s.margin / 100;
  for (let i = 0; i < c.total.length; i++) {
    if (!inScope(i)) continue;
    // Move m/2 of total votes from rep to dem; two-party sum and total are unchanged.
    const twoParty = c.dem[i] + c.rep[i];
    const dem = Math.min(twoParty, Math.max(0, c.dem[i] + (m * c.total[i]) / 2));
    c.dem[i] = dem;
    c.rep[i] = twoParty - dem;
  }
};

const applyTurnout: SwingFn<TurnoutSwing> = (c, s, inScope) => {
  const f = { dem: 1 + (s.dem ?? 0) / 100, rep: 1 + (s.rep ?? 0) / 100, other: 1 + (s.other ?? 0) / 100 };
  for (let i = 0; i < c.total.length; i++) {
    if (!inScope(i)) continue;
    c.dem[i] = Math.max(0, c.dem[i] * f.dem);
    c.rep[i] = Math.max(0, c.rep[i] * f.rep);
    c.other[i] = Math.max(0, c.other[i] * f.other);
    c.total[i] = c.dem[i] + c.rep[i] + c.other[i];
  }
};

const SWINGS: { [K in Swing['type']]: SwingFn<Extract<Swing, { type: K }>> } = {
  uniform: applyUniform,
  turnout: applyTurnout,
};

/** Resolves a swing's `states` scope to a per-unit predicate. */
function scopeFor(geo: Geography, states: string[] | undefined): (i: number) => boolean {
  if (!states?.length) return () => true;
  const { target: stateGeo, map } = geo.mappingTo('state');
  const abbr = stateGeo.attrs.abbr;
  const wanted = new Uint8Array(stateGeo.size);
  for (const s of states) {
    let j = stateGeo.indexOf(s);
    if (j < 0 && Array.isArray(abbr)) j = abbr.indexOf(s.toUpperCase());
    if (j < 0) throw new Error(`unknown state: ${s}`);
    wanted[j] = 1;
  }
  return i => wanted[map[i]] === 1;
}

/** Applies a scenario's swings to a base result. Pure: `base` is not modified. */
export function project(base: ResultSet, scenario: Scenario): ResultSet {
  const cols = {} as Columns;
  for (const c of VOTE_COLUMNS) cols[c] = base[c].slice();
  for (const swing of scenario.swings) {
    const fn = SWINGS[swing.type] as SwingFn<Swing> | undefined;
    if (!fn) throw new Error(`unknown swing type: ${(swing as Swing).type}`);
    fn(cols, swing, scopeFor(base.geography, swing.states));
  }
  return new ResultSet(base.geography, cols, { ...base.meta, kind: 'projected', scenario }, base.present);
}
