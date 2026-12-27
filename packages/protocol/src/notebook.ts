/** Portable document. Order is visual. Input references determine execution order. */
export type BlockSource =
  | { type: "inline"; code: string }
  | { type: "file"; path: string }
  | { type: "published"; reference: string };

export type InputBinding = Record<string, string>; // local name -> dataset alias, block or block.output
/** Stable uid is separate from the human-readable id used by dependencies. */
export interface InputBlock {
  language: "input";
  id: string;
  uid?: string;
  /** Provenance only. A table input instead has its reference at Notebook.inputs[id]. */
  domain?: string;
}
export interface ExecutableBlock {
  uid?: string;
  id: string;
  language: "python" | "sql" | "tsx" | "artifact";
  source: BlockSource;
  inputs: InputBinding;
  outputs: string[]; // empty for a single default output (addressed by block ID)
  execution: "manual" | "auto";
}
export type Block = { language: "markdown"; content: string } | InputBlock | ExecutableBlock
  | { language: "clear"; id: string; uid?: string };
export interface Notebook {
  title?: string;
  /** Reads raw local files or packages, so it only runs from its own project. */
  run?: "local";
  inputs: Record<string, string>; // alias -> owner/dataset@version or @latest, or raw/name in a local notebook
  blocks: Block[];
}
export interface NotebookFiles {
  entry: string;
  files: Record<string, string>; // repository-relative paths, including the entry
}
export interface NotebookRevision extends NotebookFiles {
  id: string;
  revision: string;
  title: string;
}

/** The computable steps of a notebook and the pinned inputs they read. */
export interface RunPlan {
  inputs: Record<string, string>; // aliases -> immutable references
  steps: {
    id: string;
    language: "python" | "sql";
    code: string;
    inputs: InputBinding;
    outputs: string[];
  }[];
}
