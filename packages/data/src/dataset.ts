import { tableFromIPC } from "@uwdata/flechette";
import { readManifest, type DataSource, type Level, type Manifest } from "./manifest.ts";
import { ResultSet, type ElectionRef } from "./results.ts";
import { AlignedTable, Geography } from "./table.ts";

/** Deduplicate concurrent requests, but don't poison the cache on a transient failure. */
function cached<T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = read();
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  return pending;
}

export class Dataset {
  private readonly geographies = new Map<string, Promise<Geography>>();
  private readonly tables = new Map<string, Promise<AlignedTable>>();

  private constructor(private readonly source: DataSource, readonly manifest: Manifest) {}

  static async open(source: DataSource, release?: string) {
    return new Dataset(source, await readManifest(source, release));
  }

  geography(level: Level): Promise<Geography> {
    return cached(this.geographies, level, async () => {
      const spec = this.manifest.geographies[level];
      const [bytes, parent] = await Promise.all([
        this.source.read(spec.file),
        level === "state" ? undefined : this.geography("state"),
      ]);
      return new Geography(level, spec.vintage, tableFromIPC(bytes), parent);
    });
  }

  /** Pass a full table ID or a family name plus level, e.g. ("president-2024", "county"). */
  async table(id: string, level?: Level) {
    const info = this.manifest.tables.find(t => t.id === id)
      ?? (level && this.manifest.tables.find(t => t.id === `${id}-${level}`));
    if (!info || (level && info.geography.level !== level)) {
      throw new Error(`No table ${id}${level ? " at level " + level : ""}`);
    }
    return cached(this.tables, info.id, async () => {
      const [bytes, geography] = await Promise.all([
        this.source.read(info.file),
        this.geography(info.geography.level),
      ]);
      return new AlignedTable(info, geography, tableFromIPC(bytes));
    });
  }

  async results(ref: string | ElectionRef, level: Level) {
    const id = typeof ref === "string" ? ref : `${ref.office}-${ref.year}`;
    return ResultSet.fromTable(await this.table(id, level));
  }
}
