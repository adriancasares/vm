import type { StateIcon, Visibility } from "./artifact.ts";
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
  /** Result to open first, independent of how much source is included. */
  target?: string;
  /** The local CLI matched a clean replay of the reviewed notebook. */
  verified?: boolean;
  tables: CliTable[];
  /** Local review only. Never upload samples or excluded names. */
  samples?: Record<string, LocalPreviewTable>;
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

/** Portable, credential-free link from one local entry to one publication. */
export interface CliBinding { id: string; target?: string }

/** Private metadata from the last confirmed publication, before normalization. */
export interface CliManifest {
  verified?: boolean;
  mode: CliReview["mode"];
  files: Record<string, string>;
  tables: Record<string, string>;
}

export interface CliDestination extends CliReceipt {
  /** Sibling views in the current snapshot, excluding the opening result. */
  items?: { kind: "artifact" | "dataset"; name: string }[];
  resultsOnly?: boolean;
  icon?: StateIcon;
  kind: CliReview["kind"];
  title: string;
  visibility: Visibility;
  manifest?: CliManifest;
}
