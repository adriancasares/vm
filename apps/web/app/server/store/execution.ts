import { createHash } from "node:crypto";
import type { Job, Run, RunPhase, RunPlan, RunProgress, WorkerInfo } from "@models/protocol";
import type { Kysely, Selectable } from "kysely";
import { available, inventory, storageUpdate, type Inventory, type SavedTable } from "./retained";
import { newId } from "./id";
import { type Database, toMs } from "./schema";

// Only live leases carry this host-issued map of output names to producer runs.
export type LeasedPlan = RunPlan & { reuse?: Record<string, string> };

type Device = Pick<Selectable<Database["personal_worker"]>, "id" | "owner_id">;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const leaseMs = 60_000;
const runFields = ["id", "notebook_id", "revision", "worker_id", "status", "created_at", "error", "outputs",
  "input_versions", "started_at", "finished_at", "progress"] as const;
const release = { plan: null, lease: null, expires: null };

function run(row: Pick<Selectable<Database["notebook_run"]>, typeof runFields[number]>): Run {
  return {
    id: row.id, notebookId: row.notebook_id, revision: row.revision, workerId: row.worker_id,
    ...(row.input_versions && { inputs: JSON.parse(row.input_versions) }),
    createdAt: toMs(row.created_at), status: row.status,
    ...(row.error && { error: row.error }), outputs: row.outputs ? JSON.parse(row.outputs) : [],
    ...(row.started_at != null && { startedAt: toMs(row.started_at) }),
    ...(row.finished_at != null && { finishedAt: toMs(row.finished_at) }),
    ...(row.progress && { progress: JSON.parse(row.progress) as RunProgress }),
  };
}

export function executionStore(db: Kysely<Database>) {
  const workers = (owner: string) => db.selectFrom("personal_worker").where("owner_id", "=", owner);
  const runs = (owner: string) => db.selectFrom("notebook_run").where("owner_id", "=", owner);
  const cancel = (owner: string) => db.updateTable("notebook_run").where("owner_id", "=", owner)
    .where("status", "in", ["queued", "running"])
    .set({ ...release, status: "cancelled", finished_at: Date.now() });
  const active = (device: Device, id: string, lease: string) =>
    db.updateTable("notebook_run").where("id", "=", id).where("owner_id", "=", device.owner_id)
      .where("worker_id", "=", device.id).where("status", "=", "running")
      .where("lease", "=", lease).where("expires", ">", Date.now())
      .where("worker_id", "in", workers(device.owner_id).select("id"));

  return {
    async register(owner: string, name: string) {
      const token = "mdl_worker_" + newId(48);
      const id = newId();
      await db.insertInto("personal_worker")
        .values({ id, name, owner_id: owner, digest: hash(token), last_seen: null }).execute();
      return { worker: { id, name, lastSeen: null }, token };
    },

    async workers(owner: string): Promise<WorkerInfo[]> {
      const rows = await workers(owner).select(["id", "name", "last_seen"]).orderBy("name").execute();
      return rows.map(({ id, name, last_seen }) => ({ id, name, lastSeen: last_seen == null ? null : toMs(last_seen) }));
    },

    async revoke(owner: string, id: string) {
      const row = await db.deleteFrom("personal_worker").where("id", "=", id)
        .where("owner_id", "=", owner).returning("id").executeTakeFirst();
      if (row) await cancel(owner).where("worker_id", "=", id).execute();
      return !!row;
    },

    async authenticate(token: string): Promise<Device | undefined> {
      const row = await db.selectFrom("personal_worker").select(["id", "owner_id", "last_seen"])
        .where("digest", "=", hash(token)).executeTakeFirst();
      if (!row) return;
      const now = Date.now();
      // Polling an idle queue should not write to D1 on every request.
      if (row.last_seen == null || now - toMs(row.last_seen) >= 15_000) {
        await db.updateTable("personal_worker").set({ last_seen: now }).where("id", "=", row.id).execute();
      }
      return { id: row.id, owner_id: row.owner_id };
    },

    async enqueue(owner: string, workerId: string, plan: RunPlan) {
      // Derive ownership and target from the same statement that creates the run.
      const row = await db.insertInto("notebook_run")
        .columns(["id", "owner_id", "worker_id", "notebook_id", "revision", "created_at", "status", "plan", "input_versions"])
        .expression(workers(owner).where("id", "=", workerId).select(eb => [
          eb.val(newId()).as("id"), "owner_id", "id as worker_id", eb.val(plan.notebookId).as("notebook_id"),
          eb.val(plan.revision).as("revision"), eb.val(Date.now()).as("created_at"),
          eb.val("queued").as("status"), eb.val(JSON.stringify(plan)).as("plan"),
          eb.val(JSON.stringify(plan.inputs)).as("input_versions"),
        ])).returning(runFields).executeTakeFirst();
      return row && run(row);
    },

    async claim(device: Device): Promise<(Job & { plan: LeasedPlan }) | null> {
      const now = Date.now();
      const next = runs(device.owner_id).select("id").where("worker_id", "=", device.id)
        .where(eb => eb.or([eb("status", "=", "queued"), eb("expires", "<=", now)]))
        .orderBy("created_at").orderBy("id").limit(1);
      const lease = newId(32);
      // Repeat availability outside the subquery for concurrent PostgreSQL updates.
      const row = await db.updateTable("notebook_run").where("id", "=", next)
        .where("worker_id", "in", workers(device.owner_id).select("id").where("id", "=", device.id))
        .where(eb => eb.or([eb("status", "=", "queued"), eb("expires", "<=", now)]))
        .set({ lease, status: "running", expires: now + leaseMs, started_at: now, progress: null })
        .returning(["id", "plan"]).executeTakeFirst();
      return row && row.plan ? { id: row.id, lease, plan: JSON.parse(row.plan) } : null;
    },

    async bind(device: Device, id: string, lease: string, plan: LeasedPlan) {
      return active(device, id, lease).set({ plan: JSON.stringify(plan) }).returning("id").executeTakeFirst();
    },

    async renew(device: Device, id: string, lease: string): Promise<LeasedPlan | undefined> {
      const row = await active(device, id, lease).set({ expires: Date.now() + leaseMs })
        .returning("plan").executeTakeFirst();
      if (row?.plan) return JSON.parse(row.plan);
    },

    /** Renews the lease and records the worker's current phase; the plan's notebook ID if still active. */
    async progress(device: Device, id: string, lease: string, phase: RunPhase, step?: string) {
      const now = Date.now();
      const row = await active(device, id, lease)
        .set({ expires: now + leaseMs, progress: JSON.stringify({ phase, ...(step && { step }), at: now }) })
        .returning("notebook_id").executeTakeFirst();
      return row?.notebook_id;
    },

    async finish(device: Device, id: string, lease: string,
                 result: { error: string } | { outputs: string[]; prefix: string; steps?: Record<string, number>; schemas?: RunProgress["schemas"];
                   storage?: { previous: Inventory; tables: SavedTable[] } }) {
      const update = active(device, id, lease).set({ ...release, finished_at: Date.now() });
      const storage = "storage" in result && result.storage;
      const final = "error" in result ? update.set({ status: "failed", error: result.error })
        : update.set({ status: "completed", outputs: JSON.stringify(result.outputs), output_prefix: result.prefix,
          ...(storage && storageUpdate(storage.previous, storage.tables)),
          progress: result.steps || result.schemas ? JSON.stringify({ steps: result.steps, schemas: result.schemas }) : null });
      // Check the generation read during quota calculation. The unique index
      // also arbitrates simultaneous writes on separate database connections.
      const guarded = storage ? final.where(eb => eb.not(eb.exists(eb.selectFrom("notebook_run as newer")
        .select("id").where("owner_id", "=", device.owner_id)
        .whereRef("newer.notebook_id", "=", "notebook_run.notebook_id")
        .where("storage_version", ">", storage.previous.version)))) : final;
      const row = await guarded.returning("notebook_id").executeTakeFirst();
      return row?.notebook_id;
    },

    async list(owner: string, notebookId: string) {
      const rows = await runs(owner).select(runFields).where("notebook_id", "=", notebookId)
        .orderBy("created_at", "desc").orderBy("id", "desc").limit(50).execute();
      const current = await inventory(db, owner, notebookId);
      // An infrequently run cell can still own its result beyond page one.
      const visible = new Set(rows.map(r => r.id));
      const more = [...new Set(current?.tables.map(t => t.run))].filter(id => !visible.has(id));
      for (let i = 0; i < more.length; i += 80) {
        rows.push(...await runs(owner).select(runFields).where("notebook_id", "=", notebookId)
          .where("id", "in", more.slice(i, i + 80)).execute());
      }
      return rows.map(r => available(run(r), current));
    },

    async get(owner: string, id: string) {
      const row = await runs(owner).select(runFields).where("id", "=", id).executeTakeFirst();
      return row && available(run(row), await inventory(db, owner, row.notebook_id));
    },

    async outputKey(owner: string, id: string, name: string) {
      const row = await runs(owner).select(["outputs", "output_prefix", "notebook_id"])
        .where("id", "=", id).where("status", "=", "completed").executeTakeFirst();
      if (!row?.outputs || !JSON.parse(row.outputs).includes(name)) return;
      const current = await inventory(db, owner, row.notebook_id);
      if (current) return current.tables.find(t => t.run === id && t.name === name)?.key;
      if (row.output_prefix) return row.output_prefix + name;
    },

    async cancel(owner: string, id: string) {
      return cancel(owner).where("id", "=", id).returning(["notebook_id", "worker_id"]).executeTakeFirst();
    },
  };
}
