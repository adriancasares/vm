import type { TableInfo } from "@models/data";

/** Normalized input to the release builder. Preserve string IDs and explicit missing cells. */
export type Row = { id: string } & Record<string, string | number | null>;

/** Each adapter emits one fragment per logical table. Only the builder assigns output paths. */
export interface TableFragment {
  metadata: Omit<TableInfo, "file">;
  rows: Iterable<Row> | AsyncIterable<Row>;
}
