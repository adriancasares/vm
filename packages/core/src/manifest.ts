export interface Manifest {
  version: number;
  geographies: Record<string, { table: string; parent?: string }>;
  results: ResultsEntry[];
  /** Map geometry; optional because non-map consumers don't need it. */
  shapes?: ShapesEntry;
}

/** TopoJSON files; `objects` maps topology object names to geography levels. */
export interface ShapesEntry {
  projection: string;
  national: { file: string; objects: Record<string, string> };
  /** `{state}` is replaced with the state FIPS. */
  stateDetail: { file: string; objects: Record<string, string> };
  cd: { file: string; objects: Record<string, string> };
}

export interface ResultsEntry {
  office: string;
  year: number;
  parties: { dem: string; rep: string };
  /** Census apportionment for electoral votes; selects the state geography's `ev_{year}` column. */
  apportionment?: number;
  source: string;
  levels: Record<string, { table: string; derivedFrom?: string; notes?: string[] }>;
}

export interface ElectionRef {
  office: string;
  year: number;
}

export const refKey = (r: ElectionRef) => `${r.office}-${r.year}`;
