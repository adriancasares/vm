import type { Geography } from './geography.ts';
import type { ElectionRef } from './manifest.ts';

export type VoteColumn = 'dem' | 'rep' | 'other' | 'total';
export const VOTE_COLUMNS: readonly VoteColumn[] = ['dem', 'rep', 'other', 'total'];

export interface ResultMeta {
  election: ElectionRef;
  kind: 'observed' | 'projected';
  /** Census apportionment for electoral votes (uses the `ev_{apportionment}` column; `ev` if unset). */
  apportionment?: number;
  /** The scenario that produced a projected result. */
  scenario?: unknown;
}

export interface UnitResult {
  id: string;
  name: string;
  dem: number;
  rep: number;
  other: number;
  total: number;
  /** (dem − rep) / total; positive = Democratic lead. */
  margin: number;
}

export interface ElectoralVotes {
  dem: number;
  rep: number;
  tie: number;
  /** Winner per state, aligned to the state geography. */
  winners: ('dem' | 'rep' | 'tie')[];
}

/**
 * Vote counts for every unit of one geography, as typed arrays aligned to the
 * geography's canonical index. Observed and projected results share this type.
 */
export class ResultSet {
  readonly geography: Geography;
  readonly meta: ResultMeta;
  readonly dem: Float64Array;
  readonly rep: Float64Array;
  readonly other: Float64Array;
  readonly total: Float64Array;
  /** 1 where the unit has data; absent when every unit does. Missing units hold zeros. */
  readonly present?: Uint8Array;
  private _margin?: Float64Array;

  constructor(geography: Geography, columns: Record<VoteColumn, Float64Array>, meta: ResultMeta, present?: Uint8Array) {
    for (const c of VOTE_COLUMNS) {
      if (columns[c].length !== geography.size) {
        throw new Error(`${c}: length ${columns[c].length} ≠ ${geography.level} size ${geography.size}`);
      }
    }
    this.geography = geography;
    this.meta = meta;
    this.dem = columns.dem;
    this.rep = columns.rep;
    this.other = columns.other;
    this.total = columns.total;
    if (present && present.length !== geography.size) throw new Error('present: length mismatch');
    this.present = present && present.every(v => v === 1) ? undefined : present;
  }

  private electoralColumn(states: Geography): Int32Array {
    const name = this.meta.apportionment ? `ev_${this.meta.apportionment}` : 'ev';
    const ev = states.attrs[name];
    if (!(ev instanceof Int32Array)) throw new Error(`state geography has no ${name} column`);
    return ev;
  }

  /** Whether unit i has results. */
  has(i: number): boolean {
    return !this.present || this.present[i] === 1;
  }

  get level() {
    return this.geography.level;
  }

  /** (dem − rep) / total per unit; NaN for units without results. Computed once and cached. */
  get margin(): Float64Array {
    if (!this._margin) {
      const m = new Float64Array(this.geography.size);
      for (let i = 0; i < m.length; i++) {
        m[i] = !this.has(i) ? NaN : this.total[i] > 0 ? (this.dem[i] - this.rep[i]) / this.total[i] : 0;
      }
      this._margin = m;
    }
    return this._margin;
  }

  at(i: number): UnitResult {
    return {
      id: this.geography.ids[i],
      name: this.geography.names[i],
      dem: this.dem[i],
      rep: this.rep[i],
      other: this.other[i],
      total: this.total[i],
      margin: this.margin[i],
    };
  }

  /** Look up a unit by id (FIPS, or postal code at state level). */
  get(id: string): UnitResult | undefined {
    let i = this.geography.indexOf(id);
    const abbr = this.geography.attrs.abbr;
    if (i < 0 && Array.isArray(abbr)) i = abbr.indexOf(id.toUpperCase());
    return i < 0 ? undefined : this.at(i);
  }

  rows(): UnitResult[] {
    return Array.from({ length: this.geography.size }, (_, i) => this.at(i));
  }

  /** Sum of all units. */
  totals(): Omit<UnitResult, 'id' | 'name'> {
    const sum = (a: Float64Array) => a.reduce((s, v) => s + v, 0);
    const [dem, rep, other, total] = [sum(this.dem), sum(this.rep), sum(this.other), sum(this.total)];
    return { dem, rep, other, total, margin: total > 0 ? (dem - rep) / total : 0 };
  }

  /**
   * Sum units up to an ancestor level (e.g. county → state). A parent counts as
   * missing if any of its units is, since its total would be incomplete.
   */
  aggregate(level: string): ResultSet {
    if (level === this.level) return this;
    const { target, map } = this.geography.mappingTo(level);
    const out = {} as Record<VoteColumn, Float64Array>;
    for (const c of VOTE_COLUMNS) {
      const src = this[c];
      const dst = new Float64Array(target.size);
      for (let i = 0; i < src.length; i++) dst[map[i]] += src[i];
      out[c] = dst;
    }
    let present: Uint8Array | undefined;
    if (this.present) {
      present = new Uint8Array(target.size).fill(1);
      for (let i = 0; i < this.present.length; i++) if (!this.present[i]) present[map[i]] = 0;
    }
    return new ResultSet(target, out, this.meta, present);
  }

  /**
   * Per-unit winner change from `base` to this result: 1 = flipped to Democratic,
   * −1 = flipped to Republican, 0 = no flip (or a unit missing from either result).
   */
  flipsFrom(base: ResultSet): Int8Array {
    if (base.geography !== this.geography) throw new Error('flipsFrom: geographies differ');
    const out = new Int8Array(this.geography.size);
    const side = (m: number) => (m > 0 ? 1 : m < 0 ? -1 : 0);
    const now = this.margin;
    const before = base.margin;
    for (let i = 0; i < out.length; i++) {
      const a = side(now[i]);
      if (a !== 0 && side(before[i]) === -a) out[i] = a;
    }
    return out;
  }

  /** Per-unit change in margin from `base` to this result (this − base). */
  marginShift(base: ResultSet): Float64Array {
    if (base.geography !== this.geography) throw new Error('marginShift: geographies differ');
    const a = this.margin;
    const b = base.margin;
    return a.map((v, i) => v - b[i]);
  }

  /**
   * Electoral votes, winner-take-all by plurality per state.
   * Maine and Nebraska district splits are not modeled yet.
   */
  electoralVotes(): ElectoralVotes {
    const states = this.aggregate('state');
    const ev = this.electoralColumn(states.geography);
    const result: ElectoralVotes = { dem: 0, rep: 0, tie: 0, winners: [] };
    for (let i = 0; i < states.geography.size; i++) {
      const w = states.dem[i] > states.rep[i] ? 'dem' : states.rep[i] > states.dem[i] ? 'rep' : 'tie';
      result[w] += ev[i];
      result.winners.push(w);
    }
    return result;
  }

  /** State that puts the winning party over a majority, ordered by its margin.
   * Uses the same statewide allocation assumption as electoralVotes().
   * Returns undefined when neither party has an electoral majority.
   */
  tippingPoint(): (UnitResult & { party: 'dem' | 'rep'; ev: number }) | undefined {
    const states = this.aggregate('state');
    const votes = states.electoralVotes();
    const threshold = Math.floor((votes.dem + votes.rep + votes.tie) / 2) + 1;
    const party = votes.dem >= threshold ? 'dem' : votes.rep >= threshold ? 'rep' : undefined;
    if (!party) return undefined;
    const ev = this.electoralColumn(states.geography);
    const order = Array.from({ length: states.geography.size }, (_, i) => i)
      .filter(i => votes.winners[i] === party)
      .sort((a, b) => party === 'dem' ? states.margin[b] - states.margin[a] : states.margin[a] - states.margin[b]);
    let accumulated = 0;
    for (const i of order) {
      accumulated += ev[i];
      if (accumulated >= threshold) return { ...states.at(i), party, ev: ev[i] };
    }
  }
}
