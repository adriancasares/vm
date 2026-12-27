import type { ColumnType } from "kysely";
import type { Visibility } from "@models/protocol";

/**
 * Epoch-ms timestamp column. Stored as `bigint` (INTEGER affinity on SQLite).
 * SQLite/D1 drivers return a JS number; node-postgres/PGlite return int8 as a
 * string. Selects are typed loosely and the store normalises with `toMs()`, so
 * no driver-level type parser is required.
 */
export type Millis = ColumnType<number | string | bigint, number, number>;

export interface ArtifactTable {
  id: string;
  owner_id: string;
  title: string;
  visibility: Visibility;
  runtime: string;
  entry: string;
  draft_hash: string | null;
  published_hash: string | null;
  presentation: string | null;
  forked_from: string | null;
  created_at: Millis;
  updated_at: Millis;
}

export interface RevisionTable {
  artifact_id: string;
  hash: string;
  author_id: string;
  message: string | null;
  created_at: Millis;
  /** JSON array of paths, sorted. */
  files: string;
}

export interface RevisionFileTable {
  artifact_id: string;
  hash: string;
  path: string;
  source: string;
}

/**
 * Better Auth's `user` table (owned by Better Auth; only read here). Better
 * Auth encodes dates/booleans per dialect itself (ISO text + 0/1 on SQLite,
 * timestamptz + boolean on Postgres), so those columns are typed loosely.
 */
export interface AuthUserTable {
  id: string;
  name: string;
  email: string;
  emailVerified: ColumnType<boolean | number, never, never>;
  image: string | null;
  createdAt: ColumnType<Date | string, never, never>;
  updatedAt: ColumnType<Date | string, never, never>;
}

export interface DatasetTable {
  id: string;
  owner_id: string;
  name: string;
  bytes: number;
  rows: number;
  columns: number;
  status: "pending" | "private" | "public";
  created_at: Millis;
}

export type ModelScope = "read" | "edit" | "create";

export interface Database {
  /** Owned by Better Auth. Only the columns read directly. */
  apikey: { id: string; permissions: string | null };
  mcp_connection: {
    parent_key: string;
    owner_id: string;
    client: string;
    resource: string;
    family: string;
    refresh_digest: string;
    access_digest: string;
    access_expires: Millis;
    expires: Millis;
  };
  edit_session: {
    id: string;
    digest: string;
    parent_key: string | null;
    artifact_id: string;
    base_hash: string | null;
    /** Null for direct sessions. Only temporary copies have their own draft pointer. */
    fork_hash: string | null;
    remaining: number;
    expires: Millis;
  };
  edit_revision: { session_id: string; hash: string; source: string; created_at: Millis };
  edit_budget: { bucket: string; uses: number; expires: Millis };
  chat_reply: {
    artifact_id: string;
    owner_id: string;
    code: string; // Session-only handle for polling and cancellation.
    expires: Millis;
    digest: string | null;
    snapshot: string | null;
    source: string | null;
  };
  agent_code: {
    digest: string;
    challenge: string;
    resource: string;
    owner_id: string;
    artifact_id: string;
    /** "workspace" is an account connection that also covers notebooks. */
    scope: ModelScope | "account" | "workspace";
    expires: Millis;
  };
  publication: {
    id: string; owner_id: string; notebook_id: string; kind: "artifact" | "dataset" | "notebook";
    uid: string | null; output: string | null; title: string; description: string;
    visibility: Visibility; sharing: "final" | "full"; version: number; updated_at: Millis;
  };
  publication_release: {
    publication_id: string; version: number; revision: string; snapshot: string; created_at: Millis;
  };
  frozen_input: { id: string; owner_id: string; object_key: string };
  notebook_avatar: { owner_id: string; notebook_id: string; icon: string };
  notebook_revision: {
    id: string;
    owner_id: string;
    version: number;
    entry: string;
    title: string;
    files: string;
    created_at: Millis;
  };
  dataset: DatasetTable;
  dataset_input: { ticket: string; owner_id: string; dataset_id: string; expires: Millis };
  artifact: ArtifactTable;
  library_activity: { user_id: string; content_id: string; starred: Millis; viewed: Millis };
  artifact_star: { user_id: string; artifact_id: string; created_at: Millis };
  revision: RevisionTable;
  revision_file: RevisionFileTable;
  user: AuthUserTable;
  notebook_access: {
    digest: string;
    owner_id: string;
    notebook_id: string;
    worker_id: string | null;
    scopes: string;
    expires: Millis;
  };
  personal_worker: {
    id: string;
    owner_id: string;
    name: string;
    digest: string;
    last_seen: Millis | null;
  };
  notebook_run: {
    id: string;
    owner_id: string;
    worker_id: string;
    notebook_id: string;
    revision: string;
    created_at: Millis;
    status: "queued" | "running" | "completed" | "failed" | "cancelled";
    plan: string | null;
    input_versions: string | null;
    lease: string | null;
    expires: Millis | null;
    error: string | null;
    outputs: string | null;
    output_prefix: string | null;
    storage_version: number | null;
    retained: string | null;
    pending_delete: string | null;
    started_at: Millis | null;
    finished_at: Millis | null;
    progress: string | null;
  };
}

export function toMs(value: number | string | bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`invalid timestamp: ${String(value)}`);
  return n;
}
