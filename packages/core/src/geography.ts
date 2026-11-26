/**
 * One geography level (state, county, …). Row order is the canonical index:
 * every ResultSet array at this level is aligned to it.
 */
export class Geography {
  readonly level: string;
  readonly ids: readonly string[];
  readonly names: readonly string[];
  /** Parent level, if any (county → state). */
  readonly parent: Geography | null;
  /** parentIndex[i] = index of unit i in `parent`; empty when there is no parent. */
  readonly parentIndex: Int32Array;
  /** Additional per-unit columns from the geography table (e.g. abbr, ev, kind). */
  readonly attrs: Readonly<Record<string, readonly string[] | Int32Array>>;
  private readonly index: Map<string, number>;

  constructor(opts: {
    level: string;
    ids: string[];
    names: string[];
    parent?: Geography | null;
    parentIds?: string[];
    attrs?: Record<string, string[] | Int32Array>;
  }) {
    this.level = opts.level;
    this.ids = opts.ids;
    this.names = opts.names;
    this.parent = opts.parent ?? null;
    this.attrs = opts.attrs ?? {};
    this.index = new Map(opts.ids.map((id, i) => [id, i]));
    if (this.index.size !== opts.ids.length) throw new Error(`${opts.level}: duplicate ids`);

    this.parentIndex = new Int32Array(this.parent ? opts.ids.length : 0);
    if (this.parent) {
      if (!opts.parentIds) throw new Error(`${opts.level}: parent ids required`);
      for (let i = 0; i < opts.ids.length; i++) {
        const p = this.parent.indexOf(opts.parentIds[i]);
        if (p < 0) throw new Error(`${opts.level} ${opts.ids[i]}: unknown parent ${opts.parentIds[i]}`);
        this.parentIndex[i] = p;
      }
    }
  }

  get size() {
    return this.ids.length;
  }

  indexOf(id: string): number {
    return this.index.get(id) ?? -1;
  }

  /**
   * Maps each unit to its ancestor at `level` (identity for the same level).
   * Throws if `level` is not this level or an ancestor.
   */
  mappingTo(level: string): { target: Geography; map: Int32Array } {
    let map = Int32Array.from({ length: this.size }, (_, i) => i);
    let geo: Geography = this;
    while (geo.level !== level) {
      if (!geo.parent) throw new Error(`${this.level} cannot aggregate to ${level}`);
      const step = geo.parentIndex;
      map = map.map(i => step[i]);
      geo = geo.parent;
    }
    return { target: geo, map };
  }
}
