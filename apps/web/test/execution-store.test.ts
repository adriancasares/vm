import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunPlan } from "@models/protocol";
import { executionStore } from "../app/server/store/execution";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const plan: RunPlan = {
  notebookId: "cluster", revision: "v1", inputs: { votes: "models/president-2024-county@medsl-v20" },
  steps: [{ id: "features", language: "sql", code: "select 1", inputs: {}, outputs: [] }],
};

describe.each(Object.entries(dialects))("personal execution on %s", (_, createDb) => {
  const db = createDb();
  const store = executionStore(db);
  beforeAll(() => migrateToLatest(db).then(() => {}));
  afterAll(() => db.destroy());

  it("targets a single device and rejects other owners and stale claims", async () => {
    const { worker, token } = await store.register("alice", "Laptop");
    const second = await store.register("alice", "Home");
    const other = await store.register("bob", "Laptop");
    const device = (await store.authenticate(token))!;
    expect(device).toEqual({ id: worker.id, owner_id: "alice" });
    expect(await store.authenticate("invalid")).toBeUndefined();
    expect(await store.workers("bob")).toEqual([other.worker]);
    expect(await store.enqueue("bob", worker.id, plan)).toBeUndefined();
    const run = (await store.enqueue("alice", worker.id, plan))!;
    expect(run.status).toBe("queued");
    expect(run.inputs).toEqual(plan.inputs);
    expect(await store.get("bob", run.id)).toBeUndefined();
    expect(await store.cancel("bob", run.id)).toBeUndefined();
    expect(await store.revoke("bob", worker.id)).toBe(false);
    const home = (await store.authenticate(second.token))!;
    const bob = (await store.authenticate(other.token))!;
    expect(await store.claim(home)).toBeNull();
    expect(await store.claim(bob)).toBeNull();
    const jobs = await Promise.all([store.claim(device), store.claim(device)]);
    expect(jobs.filter(Boolean)).toHaveLength(1);
    const { id, lease } = jobs.find(j => j !== null)!;
    expect(id).toBe(run.id);
    expect(await store.renew(device, id, lease)).toEqual(plan);
    expect(await store.renew(home, id, lease)).toBeUndefined();
    expect(await store.finish(bob, id, lease, { error: "no" })).toBeUndefined();
    await db.updateTable("notebook_run").where("id", "=", id).set({ expires: Date.now() }).execute();
    expect(await store.renew(device, id, lease)).toBeUndefined();
    expect(await store.finish(device, id, lease, { error: "late" })).toBeUndefined();
    const retry = (await store.claim(device))!;
    expect(retry.lease).not.toBe(lease);
    expect(retry.plan).toEqual(plan);
    expect(await store.finish(device, id, lease, { error: "stale" })).toBeUndefined();
    const result = { outputs: ["features"], prefix: "path/" };
    expect(await store.finish(device, id, retry.lease, result)).toBe("cluster");
    expect(await store.finish(device, id, retry.lease, { error: "duplicate" })).toBeUndefined();
    expect(await store.get("alice", id)).toEqual({ ...run, status: "completed", outputs: ["features"],
      startedAt: expect.any(Number), finishedAt: expect.any(Number) });
    expect(await store.outputKey("bob", id, "features")).toBeUndefined();
    expect(await store.outputKey("alice", id, "other")).toBeUndefined();
    expect(await store.outputKey("alice", id, "features")).toBe("path/features");
  });

  it("rejects late writes after cancellation or revocation and keeps historical outputs", async () => {
    const { worker, token } = await store.register("charlie", "Desktop");
    const device = (await store.authenticate(token))!;
    const queue = () => store.enqueue("charlie", worker.id, plan);
    const done = (await queue())!;
    const job = (await store.claim(device))!;
    expect(await store.finish(device, done.id, job.lease, { error: "failed" })).toBe("cluster");
    const stopped = (await queue())!;
    const first = (await store.claim(device))!;
    expect(await store.cancel("charlie", stopped.id)).toMatchObject({ notebook_id: "cluster" });
    expect(await store.renew(device, first.id, first.lease)).toBeUndefined();
    await queue();
    const last = (await store.claim(device))!;
    await queue();
    expect(await store.revoke("charlie", worker.id)).toBe(true);
    expect(await store.authenticate(token)).toBeUndefined();
    expect(await store.finish(device, last.id, last.lease, { error: "late" })).toBeUndefined();
    expect(await store.claim(device)).toBeNull();
    expect((await store.list("charlie", plan.notebookId)).map(x => x.status).sort())
      .toEqual(["cancelled", "cancelled", "cancelled", "failed"]);
    expect((await store.get("charlie", done.id))?.error).toBe("failed");
  });
});
