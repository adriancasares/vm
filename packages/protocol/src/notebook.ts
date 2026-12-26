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
  /** Run with the votermodels CLI. The host never queues this notebook for a worker. */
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
export interface WorkerInfo { id: string; name: string; lastSeen: number | null }
export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

/** Issued to a single personal worker. Only SQL and Python leave the web sandbox. */
export interface RunPlan {
  notebookId: string;
  revision: string;
  inputs: Record<string, string>; // aliases -> immutable references
  /** Compute these intermediates but omit their snapshots from the reply. */
  omit?: string[];
  /** A complete run replaces the working set, including results from deleted cells. */
  replaceAll?: boolean;
  steps: {
    id: string;
    language: "python" | "sql";
    code: string;
    inputs: InputBinding;
    outputs: string[];
  }[];
}
export interface Job {
  id: string;
  lease: string;
  plan: RunPlan;
}
export interface Run {
  id: string;
  notebookId: string;
  revision: string;
  workerId: string;
  status: RunStatus;
  createdAt: number;
  error?: string;
  inputs?: RunPlan["inputs"]; // resolved at enqueue, absent on legacy runs
  outputs: string[]; // block or block.output, Arrow IPC files
  sizes?: Record<string, number>; // retained Arrow bytes by output
  cleared?: string[]; // unavailable for download, still in run history
  startedAt?: number; // claimed by the worker; absent while queued and on legacy runs
  finishedAt?: number; // completed, failed or cancelled
  progress?: RunProgress;
}

/** What the worker last reported. Steps are plan step IDs. */
export type RunPhase = "inputs" | "container" | "step" | "uploading";
export interface RunProgress {
  phase?: RunPhase;
  step?: string; // the step running now, with phase "step"
  at?: number; // when the phase began
  schemas?: Record<string, { rows: number; columns: string[] }>; // bounded table descriptions, no rows
  steps?: Record<string, number>; // milliseconds per finished step, sent on completion
}
