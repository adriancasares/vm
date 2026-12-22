import { Buffer } from "node:buffer";
import type { Run, RunPlan } from "@models/protocol";
import { MiB } from "../../lib/datasets";
import { bearerToken } from "../auth";
import { ApiError, badRequest, handle, methodNotAllowed, notFound, readBytes, unauthorized } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { executionStore } from "../store/execution";
import { newId } from "../store/id";

const headers = { "Cache-Control": "private, no-store" };
const ok = () => new Response(null, { status: 204, headers });
const stale = () => new ApiError(409, "lost_lease", "This worker no longer holds the run.");
const tooLarge = () => new ApiError(413, "output_limit", "Keep run outputs under 10 MiB in total.");
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function body(request: Request, limit: number) {
  const bytes = await readBytes(request, limit, tooLarge);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw badRequest("Invalid JSON."); }
  if (!object(value)) throw badRequest("Expected a JSON object.");
  return value;
}

function names(plan: RunPlan) {
  return plan.steps.flatMap(step => step.outputs.length ? step.outputs.map(o => step.id + "." + o) : [step.id]);
}

// Only the notebook service submits a plan, after authorizing and resolving its revision.
export async function enqueue(s: Services, owner: string, workerId: string, plan: RunPlan): Promise<Run> {
  const outputs = names(plan);
  if (!outputs.length || outputs.length > 100 || outputs.some(o => !/^[\w.-]{1,256}$/.test(o))
      || new Set(outputs).size !== outputs.length) throw badRequest("Expected 1–100 distinct notebook outputs.");
  if (Buffer.byteLength(JSON.stringify(plan)) > MiB) throw badRequest("The execution plan exceeds 1 MiB.");
  const run = await executionStore(s.db).enqueue(owner, workerId, plan);
  if (!run) throw notFound("Worker unavailable.");
  return run;
}

function decode(plan: RunPlan, outputs: unknown) {
  const expected = names(plan);
  if (!object(outputs) || Object.keys(outputs).length !== expected.length) throw badRequest("Unexpected outputs.");
  let size = 0;
  return expected.map(name => {
    const value = outputs[name];
    if (typeof value !== "string" || !Object.hasOwn(outputs, name)) throw badRequest("Missing output " + name);
    const bytes = Buffer.from(value, "base64");
    size += bytes.length;
    if (size > 10 * MiB) throw tooLarge();
    // Keep worker data opaque in the host. Check IPC file framing before storing it.
    if (bytes.length < 20 || bytes.toString("base64") !== value ||
        bytes.toString("utf8", 0, 6) !== "ARROW1" || bytes.toString("utf8", bytes.length - 6) !== "ARROW1" ||
        bytes.readUInt32LE(bytes.length - 10) > bytes.length - 18) {
      throw badRequest("Expected a base64 Arrow IPC file for " + name);
    }
    return { name, bytes };
  });
}

async function dispatch(request: Request, s: Services, token: string) {
  const store = executionStore(s.db);
  const device = await store.authenticate(token);
  if (!device) throw unauthorized("Invalid worker credential.");
  const { action, id, lease, outputs, error } = await body(request, 14 * MiB);
  if (action === "claim") return json(await store.claim(device));
  if (typeof id !== "string" || typeof lease !== "string") throw badRequest("Expected a run ID and lease.");
  if (action === "fail") {
    if (typeof error !== "string" || !error) throw badRequest("Expected a failure message.");
    if (!await store.finish(device, id, lease, { error: error.slice(0, 8192) })) throw stale();
    return ok();
  }
  if (action !== "complete" && action !== "heartbeat") throw badRequest("Unknown worker action.");
  const plan = await store.renew(device, id, lease);
  if (!plan) throw stale();
  if (action === "heartbeat") return ok();

  // A duplicate completion cannot overwrite the winner's bytes. Publish only
  // the winning prefix and only after the entire set of uploads succeeds.
  const files = decode(plan, outputs);
  const prefix = "runs/" + id + "/" + newId() + "/";
  const uploaded: string[] = [];
  const discard = () => Promise.all(uploaded.map(key => s.artifacts.delete(key)));
  try {
    for (const file of files) {
      const key = prefix + file.name;
      uploaded.push(key);
      await s.artifacts.put(key, new Uint8Array(file.bytes).buffer);
    }
  } catch (error) {
    await discard();
    throw error;
  }
  if (!await store.finish(device, id, lease, { prefix, outputs: files.map(f => f.name) })) {
    await discard();
    throw stale();
  }
  return ok();
}

export function workersApi(request: Request, s: Services) {
  return handle(async () => {
    const token = bearerToken(request.headers);
    if (token && request.method === "POST") return dispatch(request, s, token);
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const store = executionStore(s.db);
    if (request.method === "GET") return json(await store.workers(user.id));
    if (request.method === "POST") {
      const { name } = await body(request, 1024);
      if (typeof name !== "string" || !name.trim() || name.length > 100) throw badRequest("Expected a worker name.");
      return json(await store.register(user.id, name.trim()), 201);
    }
    if (request.method === "DELETE") {
      const id = new URL(request.url).searchParams.get("id");
      if (!id || !await store.revoke(user.id, id)) throw notFound();
      return ok();
    }
    return methodNotAllowed("GET, POST, DELETE");
  });
}

export async function getRunOutput(s: Services, owner: string, id: string, name: string): Promise<ArrayBuffer> {
  const key = await executionStore(s.db).outputKey(owner, id, name);
  const blob = key && await s.artifacts.get(key);
  if (!blob) throw notFound();
  return blob.arrayBuffer();
}

export function runsApi(request: Request, s: Services) {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const store = executionStore(s.db);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (request.method === "DELETE") {
      if (!id || !await store.cancel(user.id, id)) throw notFound("No active run.");
      return ok();
    }
    if (request.method === "POST") {
      const name = params.get("output");
      const key = id && name && await store.outputKey(user.id, id, name);
      if (!key) throw notFound();
      const ticket = await s.store.datasets.issueOutput(user.id, key);
      return new Response(ticket, { headers });
    }
    if (request.method !== "GET") return methodNotAllowed("GET, POST, DELETE");
    if (!id) {
      const notebookId = params.get("notebookId");
      if (!notebookId) throw badRequest("Choose a notebook or run.");
      return json(await store.list(user.id, notebookId));
    }
    const output = params.get("output");
    if (output != null) {
      const bytes = await getRunOutput(s, user.id, id, output);
      return new Response(bytes, { headers: { ...headers, "Content-Type": "application/vnd.apache.arrow.file",
        "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff" } });
    }
    const run = await store.get(user.id, id);
    if (!run) throw notFound();
    return json(run);
  });
}
