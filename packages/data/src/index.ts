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
    /** Arrow IPC of canonical ids and names, plus parent state ids below state level. */
    file: string;
  }>;
  shapes: {
    national: Record<Level, ShapeFile>;
    detail: Partial<Record<Level, ShapeFile>>;
  };
  tables: TableInfo[];
}
