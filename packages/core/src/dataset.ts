import { tableFromIPC, type Table } from '@uwdata/flechette';
import { Geography } from './geography.ts';
import { refKey, type ElectionRef, type Manifest, type ResultsEntry } from './manifest.ts';
import { ResultSet, VOTE_COLUMNS, type VoteColumn } from './results.ts';
import { project, type Scenario } from './scenario.ts';
import type { DataSource } from './source.ts';

const GEO_BASE_COLUMNS = new Set(['id', 'name', 'parent']);

/**
 * Entry point to the data: reads the manifest, loads tables lazily, and caches
 * them. Environment-agnostic; all I/O goes through the DataSource.
 */
export class Dataset {
  readonly manifest: Manifest;
  private readonly source: DataSource;
  private readonly geoCache = new Map<string, Promise<Geography>>();
  private readonly resultCache = new Map<string, Promise<ResultSet>>();

  private constructor(source: DataSource, manifest: Manifest) {
    this.source = source;
    this.manifest = manifest;
  }

  static async open(source: DataSource): Promise<Dataset> {
    const manifest = JSON.parse(new TextDecoder().decode(await source.read('manifest.json'))) as Manifest;
    if (manifest.version !== 1) throw new Error(`unsupported manifest version ${manifest.version}`);
    return new Dataset(source, manifest);
  }

  /** Elections available, with the levels each has data for. */
  elections(): { office: string; year: number; levels: string[] }[] {
    return this.manifest.results.map(r => ({ office: r.office, year: r.year, levels: Object.keys(r.levels) }));
  }

  /** The most recent earlier election for the same office, if any. */
  previous(ref: ElectionRef): ElectionRef | undefined {
    const earlier = this.manifest.results
      .filter(r => r.office === ref.office && r.year < ref.year)
      .sort((a, b) => b.year - a.year)[0];
    return earlier && { office: earlier.office, year: earlier.year };
  }

    geography(level: string): Promise<Geography> {
    let p = this.geoCache.get(level);
    if (!p) {
      p = this.loadGeography(level);
      this.geoCache.set(level, p);
    }
    return p;
  }

  /** Observed results for an election at a level. Defaults to the finest level available. */
  results(ref: ElectionRef, level?: string): Promise<ResultSet> {
    const entry = this.entry(ref);
    const lvl = level ?? this.finestLevel(entry);
    if (!entry.levels[lvl]) throw new Error(`${refKey(ref)} has no ${lvl}-level results`);
    const key = `${refKey(ref)}:${lvl}`;
    let p = this.resultCache.get(key);
    if (!p) {
      p = this.loadResults(entry, lvl);
      this.resultCache.set(key, p);
    }
    return p;
  }

  /** Runs a scenario at `level` (default: the base election's finest level). */
  async run(scenario: Scenario, opts: { level?: string } = {}): Promise<ResultSet> {
    return project(await this.results(scenario.base, opts.level), scenario);
  }

  private entry(ref: ElectionRef): ResultsEntry {
    const e = this.manifest.results.find(r => r.office === ref.office && r.year === ref.year);
    if (!e) throw new Error(`no results for ${refKey(ref)}`);
    return e;
  }

  /** The level with the most ancestors, i.e. the most detailed one. */
  private finestLevel(entry: ResultsEntry): string {
    const depth = (lvl: string): number => {
      const parent = this.manifest.geographies[lvl]?.parent;
      return parent ? 1 + depth(parent) : 0;
    };
    return Object.keys(entry.levels).sort((a, b) => depth(b) - depth(a))[0];
  }

  private async table(path: string): Promise<Table> {
    return tableFromIPC(await this.source.read(path));
  }

  private async loadGeography(level: string): Promise<Geography> {
    const spec = this.manifest.geographies[level];
    if (!spec) throw new Error(`unknown geography level: ${level}`);
    const [t, parent] = await Promise.all([
      this.table(spec.table),
      spec.parent ? this.geography(spec.parent) : Promise.resolve(null),
    ]);
    const strings = (name: string) => Array.from(t.getChild(name).toArray() as ArrayLike<string>);
    const attrs: Record<string, string[] | Int32Array> = {};
    for (const name of t.names) {
      if (GEO_BASE_COLUMNS.has(name)) continue;
      const values = t.getChild(name).toArray();
      attrs[name] = values instanceof Int32Array ? values : Array.from(values as ArrayLike<string>);
    }
    return new Geography({
      level,
      ids: strings('id'),
      names: strings('name'),
      parent,
      parentIds: parent ? strings('parent') : undefined,
      attrs,
    });
  }

  private async loadResults(entry: ResultsEntry, level: string): Promise<ResultSet> {
    const [t, geo] = await Promise.all([this.table(entry.levels[level].table), this.geography(level)]);
    const ids = t.getChild('id').toArray() as ArrayLike<string>;
    const cols = {} as Record<VoteColumn, Float64Array>;
    for (const c of VOTE_COLUMNS) cols[c] = new Float64Array(geo.size);
    const src = VOTE_COLUMNS.map(c => t.getChild(c).toArray() as ArrayLike<number>);
    const seen = new Uint8Array(geo.size);
    // Reorder rows by id into the geography's canonical index.
    for (let r = 0; r < ids.length; r++) {
      const i = geo.indexOf(ids[r]);
      if (i < 0) throw new Error(`${refKey(entry)} ${level}: unknown id ${ids[r]}`);
      seen[i] = 1;
      VOTE_COLUMNS.forEach((c, k) => (cols[c][i] = src[k][r]));
    }
    // Units without rows (e.g. boundaries that changed since this election) are marked missing.
    return new ResultSet(geo, cols, { election: { office: entry.office, year: entry.year }, kind: 'observed', apportionment: entry.apportionment }, seen);
  }
}
