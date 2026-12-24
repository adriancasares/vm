import type { Visibility } from "./artifact.ts";
import type { NotebookFiles } from "./notebook.ts";

/** Only the projected notebook and these Arrow outputs may cross the upload boundary. */
export interface CliTable { name: string; bytes: number; sha256: string }
export interface CliReview {
  id: string;
  title: string;
  kind: "notebook" | "artifact" | "dataset";
  mode: "presentation" | "full" | "reproducible";
  visibility: Visibility;
  source: NotebookFiles;
  target?: string;
  tables: CliTable[];
  excluded: string[];
  warnings: string[];
  totalBytes: number;
}

export interface CliReceipt {
  notebookId: string;
  revision: string;
  id: string;
  version: number;
  url: string;
}

/** The one table selected for an anonymous local preview. No session or paths. */
export interface LocalPreviewTable {
  rows: Record<string, unknown>[];
  total: number;
  columns?: string[];
}
