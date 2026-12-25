/** Paths are relative to the release manifest. HTTP and in-memory readers share this interface. */
export interface DataSource {
  read(path: string): Promise<Uint8Array>;
}

export type Level = "state" | "county" | "cd";

/** A district number alone does not identify a district across plans. */
export interface GeographyRef {
  level: Level;
  vintage: string;
}

export interface ShapeFile {
  file: string;
  object: string;
}

export interface Column {
  description: string;
  kind: "id" | "category" | "count" | "fraction";
  units: string;
}

export interface TableInfo {
  id: string;
  /** Revision of this table, independent of the election year and boundary vintage. */
  revision: string;
  geography: GeographyRef;
  /** Arrow IPC with a unique UTF-8 id column. Missing rows are unknown, never zero. */
  file: string;
  columns: Record<string, Column> & { id: Column & { kind: "id" } };
  coverage: "complete" | "partial";
  source: string;
  /** Pinned upstream identifier or checksum, independent of our table revision. */
  sourceVersion: string;
  license: string;
}

/** One immutable snapshot. The shape layout is structurally compatible with @models/map. */
export interface Manifest {
  version: 2;
  release: string;
  geographies: Record<Level, {
    vintage: string;
    /**
     * Revision of the drawing of this vintage's shapes. Changes when the same
     * plan is redrawn more accurately; the ids, names and parents do not change.
     */
    drawing?: string;
    /** Arrow IPC of canonical ids and names, plus parent state ids below state level. */
    file: string;
  }>;
  shapes: {
    national: Record<Level, ShapeFile>;
    /** `water` is optional: each state's coastal water, drawn over the map when zoomed to it. */
    detail: Partial<Record<Level | "water", ShapeFile>>;
    /**
     * Optional local detail for urban areas. `file` holds `{metro}` for an id from
     * `index`. Includes OpenStreetMap data, so anything showing it must credit that.
     */
    metros?: { index: string; file: string };
  };
  tables: TableInfo[];
}

const levels: Level[] = ["state", "county", "cd"];

function check(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`Invalid manifest: ${field}`);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function file(path: unknown) {
  check(text(path) && path.split("/").every(part =>
    part !== "." && part !== ".." && /^[\w.{}+-]+$/.test(part)
  ), `expected a release-relative file path, got ${path}`);
}

/** Validate references at open time, before a caller requests any Arrow or shape files. */
export async function readManifest(source: DataSource, release?: string): Promise<Manifest> {
  if (release !== undefined) check(/^[0-9a-f]{64}$/.test(release), "release pin");
  const bytes = await source.read(release === undefined ? "manifest.json" : `manifest-${release}.json`);
  const manifest: Manifest = JSON.parse(new TextDecoder().decode(bytes));
  check(manifest?.version === 2, "expected version 2");
  check(text(manifest.release), "release");
  if (release !== undefined) check(manifest.release === release, "release pin mismatch");
  check(Array.isArray(manifest.tables), "tables");
  check(manifest.shapes?.detail && typeof manifest.shapes.detail === "object", "shapes.detail");
  for (const level of levels) {
    const geo = manifest.geographies?.[level];
    check(text(geo?.vintage), `${level} vintage`);
    check(geo.drawing === undefined || text(geo.drawing), `${level} drawing`);
    file(geo.file);
    const shape = manifest.shapes.national?.[level];
    check(text(shape?.object), `${level} shape object`);
    file(shape.file);
    const detail = manifest.shapes.detail[level];
    if (detail !== undefined) {
      check(text(detail?.object), `${level} detail object`);
      file(detail.file);
    }
  }

  const water = manifest.shapes.detail.water;
  if (water !== undefined) {
    check(text(water?.object), "water shape object");
    file(water.file);
  }
  const metros = manifest.shapes.metros;
  if (metros !== undefined) {
    file(metros?.index);
    file(metros.file);
    check(metros.file.includes("{metro}"), "metro file pattern");
  }

  const known = new Set<string>();
  for (const table of manifest.tables) {
    check(text(table?.id), "table id");
    check(!known.has(table.id), `duplicate table ${table.id}`);
    known.add(table.id);
    const level = table.geography?.level;
    check(levels.includes(level), `${table.id} geography`);
    check(table.geography.vintage === manifest.geographies[level].vintage, `${table.id} vintage mismatch`);
    file(table.file);
    check([table.revision, table.source, table.sourceVersion, table.license].every(text), `${table.id} metadata`);
    check(["complete", "partial"].includes(table.coverage), `${table.id} coverage`);
    check(table.columns?.id?.kind === "id", `${table.id} id column`);
    for (const [name, column] of Object.entries(table.columns)) {
      check(text(name) && text(column?.description) && text(column.units)
        && ["id", "category", "count", "fraction"].includes(column.kind), `${table.id} column ${name}`);
    }
  }
  return manifest;
}
