import type { Job, RunPlan, WorkerInfo } from "@models/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readInput } from "../app/server/api/datasets";
import { enqueue, runsApi, workersApi } from "../app/server/api/execution";
import { devSignIn } from "../app/server/api/dev";
import { createServices } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const plan: RunPlan = {
  notebookId: "test", revision: "v1", inputs: {},
  steps: [{ id: "clusters", language: "python", code: "pass", inputs: {}, outputs: ["groups"] }],
};

// The HTTP service checks framing only. Stand in for opaque Arrow files.
const framed = (marker: number) =>
  Buffer.concat([Buffer.from("ARROW1"), Buffer.alloc(16, marker), Buffer.alloc(4), Buffer.from("ARROW1")]);
const outputs = (marker = 1) => ({ "clusters.groups": framed(marker).toString("base64") });

describe.each(Object.entries(dialects))("worker HTTP API on %s", (_, createDb) => {
  const db = createDb();
  const files = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {
    async get(key) {
      const value = files.get(key);
      return value && { arrayBuffer: async () => value } || null;
    },
    async head(key) { return files.has(key) || null; },
    async put(key, value) {
      if (typeof value === "string") throw Error("Expected bytes");
      files.set(key, value);
    },
    async delete(key) { files.delete(key); },
  });
  const request = (query: string, headers: Record<string, string>, body?: object, method = body ? "POST" : "GET") =>
    new Request(origin + query, { method, headers, body: body && JSON.stringify(body) });
  async function login(userId: string) {
    const res = await devSignIn(request("/", {}, { userId }), s);
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    return { cookie, id: (await res.json() as { user: { id: string } }).user.id };
  }
  let owner: Awaited<ReturnType<typeof login>>;
  let other: typeof owner;
  beforeAll(async () => {
    await migrateToLatest(db);
    owner = await login("owner");
    other = await login("other");
  });
  afterAll(() => db.destroy());

  async function register() {
    const res = await workersApi(request("/", { cookie: owner.cookie }, { name: "Laptop" }), s);
    expect(res.status).toBe(201);
    const { worker, token } = await res.json() as { worker: WorkerInfo; token: string };
    const submit = (body: object) => workersApi(request("/", { authorization: "Bearer " + token }, body), s);
    return { worker, token, submit };
  }

  it("ties execution and output access to the authenticated worker and owner", async () => {
    const { cookie } = owner;
    const stranger = { cookie: other.cookie };
    expect((await workersApi(request("/", { cookie, origin: "null" }, { name: "Laptop" }), s)).status).toBe(403);
    expect((await workersApi(request("/", {}, { name: "Laptop" }), s)).status).toBe(401);
    const { worker, token, submit } = await register();
    expect(await (await workersApi(request("/", { cookie }), s)).json()).toEqual([worker]);
    expect(await (await workersApi(request("/", stranger), s)).json()).toEqual([]);
    expect((await workersApi(request("/", { cookie, authorization: "Bearer invalid" }, { action: "claim" }), s)).status).toBe(401);
    expect((await workersApi(request("?id=" + worker.id, stranger, undefined, "DELETE"), s)).status).toBe(404);
    expect(await (await submit({ action: "claim" })).json()).toBeNull();
    await expect(enqueue(s, other.id, worker.id, plan)).rejects.toMatchObject({ status: 404 });
    const run = await enqueue(s, owner.id, worker.id, plan);
    const query = "?id=" + run.id;
    expect((await runsApi(request(query, { authorization: "Bearer " + token }), s)).status).toBe(401);
    expect((await runsApi(request(query, stranger, undefined, "DELETE"), s)).status).toBe(404);
    expect(await (await runsApi(request("?notebookId=test", { cookie }), s)).json()).toEqual([run]);
    const claimed = await (await submit({ action: "claim" })).json() as Job;
    expect(claimed.plan).toEqual(plan);
    const job = { id: claimed.id, lease: claimed.lease };
    expect((await submit({ ...job, action: "heartbeat" })).status).toBe(204);
    for (const invalid of [{}, { unexpected: "xxx" }, { "clusters.groups": "invalid" }]) {
      expect((await submit({ ...job, action: "complete", outputs: invalid })).status).toBe(400);
    }
    expect(files.size).toBe(0);
    const concurrent = await Promise.all([1, 2].map(i => submit({ ...job, action: "complete", outputs: outputs(i) })));
    expect(concurrent.map(r => r.status).sort()).toEqual([204, 409]);
    expect(files.size).toBe(1);
    const winner = concurrent.findIndex(r => r.status === 204) + 1;
    const output = query + "&output=clusters.groups";
    expect((await runsApi(request(output, stranger), s)).status).toBe(404);
    expect((await runsApi(request(output, stranger, {}), s)).status).toBe(404);
    const ticket = await (await runsApi(request(output, { cookie }, {}), s)).text();
    const consume = () => readInput(new Request(origin, { method: "POST", body: ticket }), s, "selected");
    const granted = await consume();
    expect(granted.headers.get("X-Table-Format")).toBe("arrow");
    expect(Buffer.from(await granted.arrayBuffer())).toEqual(framed(winner));
    expect((await consume()).status).toBe(404);
    const res = await runsApi(request(output, { cookie }), s);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(framed(winner));
    expect(await (await runsApi(request(query, { cookie }), s)).json())
      .toEqual({ ...run, status: "completed", outputs: ["clusters.groups"] });
    expect((await workersApi(request("?id=" + worker.id, { cookie }, undefined, "DELETE"), s)).status).toBe(204);
    expect((await submit({ action: "claim" })).status).toBe(401);
    expect((await runsApi(request(output, { cookie }), s)).status).toBe(200);
  });

  it("handles worker errors and cancellation", async () => {
    const { worker, submit } = await register();
    const claim = async () => {
      const { id } = await enqueue(s, owner.id, worker.id, plan);
      const { lease } = await (await submit({ action: "claim" })).json() as Job;
      return { id, lease };
    };
    const failed = await claim();
    expect((await submit({ ...failed, action: "fail", error: "bad code" })).status).toBe(204);
    const headers = { cookie: owner.cookie };
    expect(await (await runsApi(request("?id=" + failed.id, headers), s)).json())
      .toMatchObject({ error: "bad code", status: "failed" });
    const cancelled = await claim();
    expect((await runsApi(request("?id=" + cancelled.id, headers, undefined, "DELETE"), s)).status).toBe(204);
    expect((await submit({ ...cancelled, action: "heartbeat" })).status).toBe(409);
  });
});
