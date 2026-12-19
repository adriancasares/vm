import type { AlignedTable, Geography } from "./table.ts";

export interface ElectionRef {
  office: string;
  year: number;
}

export type Swing =
  | { type: "uniform"; margin: number }
  | { type: "turnout"; dem?: number; rep?: number; other?: number };

export interface Scenario {
  swings: readonly Swing[];
}

type Votes = { dem: Float64Array; rep: Float64Array; total: Float64Array };

function fromVotes(geography: Geography, votes: Votes, projected: boolean) {
  const margin = votes.total.map((total, i) => {
    const dem = votes.dem[i];
    const rep = votes.rep[i];
    if ([dem, rep, total].some(Number.isNaN)) return NaN;
    if (dem < 0 || rep < 0 || dem + rep > total + 1e-8 || !Number.isFinite(total)) {
      throw new Error(`Invalid vote counts for ${geography.ids[i]}`);
    }
    return total > 0 ? (dem - rep) / total : NaN;
  });
  return new ResultSet(geography, margin, projected, votes);
}

/** Observed or projected D-minus-R margins as fractions of all votes. */
export class ResultSet {
  readonly margins: Readonly<Record<string, number>>;

  constructor(
    readonly geography: Geography,
    readonly margin: Float64Array,
    readonly projected: boolean,
    readonly votes?: Votes,
  ) {
    this.margins = geography.keyed(margin);
  }

  static fromTable(table: AlignedTable) {
    const { geography, info } = table;
    if (["dem", "rep", "total"].every(key => Object.hasOwn(info.columns, key))) {
      return fromVotes(geography, { dem: table.col("dem"), rep: table.col("rep"), total: table.col("total") }, false);
    }
    const margin = table.col("margin");
    if (margin.some(x => Math.abs(x) > 1)) throw new Error(`${info.id}: invalid margin fraction`);
    return new ResultSet(geography, margin, false);
  }

  /** Uniform margin shift in percentage points. Positive values move toward Democrats. */
  swing(points: number): ResultSet {
    if (!Number.isFinite(points)) throw new Error("Expected a finite margin shift");
    const change = points / 100;
    if (!this.votes) {
      const margin = this.margin.map(value => Math.max(-1, Math.min(1, value + change)));
      return new ResultSet(this.geography, margin, true);
    }
    const { total, rep, dem } = this.votes;
    const next = dem.map((value, i) => Math.max(0, Math.min(value + rep[i], value + total[i] * change / 2)));
    return fromVotes(this.geography, {
      dem: next,
      rep: rep.map((value, i) => value + dem[i] - next[i]),
      total,
    }, true);
  }

  /** Aggregate counts before recomputing margins. Missing children invalidate the whole state. */
  aggregate(level: "state"): ResultSet {
    if (this.geography.level === level) return this;
    const { parent, parentIndex } = this.geography;
    if (!parent || !this.votes) throw new Error("Aggregation requires vote counts and a state geography");
    const size = parent.ids.length;
    const seen = new Uint8Array(size);
    const votes = { dem: new Float64Array(size), rep: new Float64Array(size), total: new Float64Array(size) };
    for (const name of ["dem", "rep", "total"] as const) {
      const column = this.votes[name];
      const output = votes[name];
      parentIndex.forEach((p, i) => {
        seen[p] = 1;
        output[p] += column[i]; // NaN propagates for missing children.
      });
      seen.forEach((hasChild, i) => { if (!hasChild) output[i] = NaN; });
    }
    return fromVotes(parent, votes, this.projected);
  }

  /** Current minus previous margin by ID. Order can change between compatible releases. */
  marginShift(previous: ResultSet) {
    if (previous.geography.level !== this.geography.level || previous.geography.vintage !== this.geography.vintage) {
      throw new Error("Cannot compare different geography levels or vintages");
    }
    return this.margin.map((value, i) => value - (previous.margins[this.geography.ids[i]] ?? NaN));
  }
}

/** Apply a scenario in order, leaving the base result untouched. Turnout adjustments are percentages. */
export function project(base: ResultSet, scenario: Scenario): ResultSet {
  return scenario.swings.reduce((result, swing) => {
    if (swing.type === "uniform") return result.swing(swing.margin);
    if (swing.type !== "turnout") throw new Error("Unsupported swing");
    if (!result.votes) throw new Error("Turnout requires vote counts");
    const factor = (delta = 0) => {
      if (!Number.isFinite(delta) || delta < -100) throw new Error("Invalid turnout adjustment");
      return 1 + delta / 100;
    };
    const d = factor(swing.dem);
    const r = factor(swing.rep);
    const o = factor(swing.other);
    const before = result.votes;
    const dem = before.dem.map(value => value * d);
    const rep = before.rep.map(value => value * r);
    const total = before.total.map((value, i) => dem[i] + rep[i] + (value - before.dem[i] - before.rep[i]) * o);
    return fromVotes(result.geography, { dem, rep, total }, true);
  }, base);
}
