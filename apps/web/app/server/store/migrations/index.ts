import { m0020_library } from "./0020_library";
import { m0019_notebook_storage } from "./0019_notebook_storage";
import { m0018_publications } from "./0018_publications";
import { m0017_notebook_avatar } from "./0017_notebook_avatar";
import { m0016_run_progress } from "./0016_run_progress";
import { m0015_run_inputs } from "./0015_run_inputs";
import { m0014_notebook_access } from "./0014_notebook_access";
import { m0013_execution } from "./0013_execution";
import { m0012_notebooks } from "./0012_notebooks";
import { m0011_mcp_connections } from "./0011_mcp_connections";
import { m0010_edit_sessions } from "./0010_edit_sessions";
import { m0009_chat_exchange } from "./0009_chat_exchange";
import { m0008_chat_replies } from "./0008_chat_replies";
import { m0007_agent_codes } from "./0007_agent_codes";
import type { Kysely } from "kysely";
import { type Migration, type MigrationResultSet, Migrator } from "kysely/migration";
import { m0006_artifact_stars } from "./0006_artifact_stars";
import { m0005_dataset_inputs } from "./0005_dataset_inputs";
import { m0004_datasets } from "./0004_datasets";
import { m0001_artifacts } from "./0001_artifacts";
import { m0003_presentation } from "./0003_presentation";
import { m0002_better_auth } from "./0002_better_auth";

/**
 * Every schema migration, in order. Explicit list (no FileMigrationProvider):
 * Workers have no filesystem. Names sort lexically, so keep the NNNN_ prefix.
 *
 * How these get applied:
 * - D1 (local and remote): `apps/web/migrations/NNNN_*.sql`, generated from
 *   this list by `pnpm --filter web db:generate` (a vitest file snapshot that
 *   also fails `pnpm test` if the SQL drifts), applied with
 *   `wrangler d1 migrations apply` (`db:migrate:local`). Wrangler tracks them
 *   in its own `d1_migrations` table, so don't also run `migrateToLatest` on D1.
 * - Anything else (tests, Postgres, self-hosting): `migrateToLatest(db)`.
 */
export const migrations: Record<string, Migration> = {
  "0001_artifacts": m0001_artifacts,
  "0002_better_auth": m0002_better_auth,
  "0003_presentation": m0003_presentation,
  "0004_datasets": m0004_datasets,
  "0005_dataset_inputs": m0005_dataset_inputs,
  "0006_artifact_stars": m0006_artifact_stars,
  "0007_agent_codes": m0007_agent_codes,
  "0008_chat_replies": m0008_chat_replies,
  "0009_chat_exchange": m0009_chat_exchange,
  "0010_edit_sessions": m0010_edit_sessions,
  "0011_mcp_connections": m0011_mcp_connections,
  "0012_notebooks": m0012_notebooks,
  "0013_execution": m0013_execution,
  "0014_notebook_access": m0014_notebook_access,
  "0015_run_inputs": m0015_run_inputs,
  "0016_run_progress": m0016_run_progress,
  "0017_notebook_avatar": m0017_notebook_avatar,
  "0018_publications": m0018_publications,
  "0019_notebook_storage": m0019_notebook_storage,
  "0020_library": m0020_library,
};

/**
 * Apply all pending migrations with Kysely's Migrator. Transactions are off:
 * D1 has none and the README forbids relying on them, so a migration that
 * fails midway must be fixed forward.
 */
export async function migrateToLatest(db: Kysely<any>): Promise<MigrationResultSet> {
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
    disableTransactions: true,
  });
  const result = await migrator.migrateToLatest();
  if (result.error) throw result.error;
  return result;
}
