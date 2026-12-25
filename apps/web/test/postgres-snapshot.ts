import { PGlite } from "@electric-sql/pglite";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext { postgresSnapshot: string }
}

/** Initialise one empty Postgres cluster per run. Tests each restore a private copy. */
export default async function setup(project: TestProject) {
  const db = new PGlite();
  // dumpDataDir never settles on a database that is still starting. Vitest then
  // exits with code 0 before running any tests.
  await db.waitReady;
  const dump = await db.dumpDataDir("none");
  const dir = await mkdtemp(join(tmpdir(), "models-postgres-"));
  const path = join(dir, "empty.tar");
  await writeFile(path, Buffer.from(await dump.arrayBuffer()));
  await db.close();
  project.provide("postgresSnapshot", path);
  return () => rm(dir, { recursive: true, force: true });
}
