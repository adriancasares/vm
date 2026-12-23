import type { NotebookRevision, RunPlan } from "@models/protocol";
import { computation, datasetReference, freshness } from "../notebook/plan";
import type { Services } from "./services";
import { executionStore, type LeasedPlan } from "./store/execution";
import { notebooks } from "./store/notebooks";
import { inventory } from "./store/retained";

// Decide at claim time. A worker can be offline long enough for earlier jobs
// to finish, tables to be cleared, or an expired lease to need another try.
export async function reusableTables(s: Services, owner: string, plan: RunPlan) {
  if (plan.replaceAll || plan.steps.length < 2) return;
  const tables = (await inventory(s.db, owner, plan.notebookId))?.tables ?? [];
  if (!tables.length) return;
  const store = notebooks(s.db, owner);
  const source = await store.read(plan.notebookId, plan.revision);
  const revisions = new Map<string, NotebookRevision>([[source.revision, source]]);
  const runs = await executionStore(s.db).list(owner, plan.notebookId);
  // Freshness compares the saved source and resolved versions. Use the
  // versions pinned at enqueue even if @latest has since moved.
  const target = plan.steps.at(-1)!.id;
  const refs = computation(source, target).inputs;
  const status = Object.fromEntries(Object.entries(refs).map(([alias, ref]) => [ref, plan.inputs[alias]]));

  // Rerunning a producer (e.g. a URL fetch) can change data without any
  // source change. Propagate its completion time through the graph.
  const updated = new Map<string, number>();
  for (const run of runs) {
    if (run.status !== "completed") continue;
    for (const name of [...run.outputs, ...(run.cleared ?? [])]) {
      updated.set(name, Math.max(updated.get(name) ?? 0, run.finishedAt ?? run.createdAt));
    }
  }
  const upstream = new Map<string, number>();
  for (const step of plan.steps) {
    let latest = 0;
    for (const name of Object.values(step.inputs)) {
      latest = Math.max(latest, updated.get(name) ?? 0, upstream.get(name.split(".")[0]) ?? 0);
    }
    upstream.set(step.id, latest);
  }

  async function retained(id: string, names: string[]) {
    const run = runs.find(r => r.status === "completed" && names.every(n => r.outputs.includes(n)));
    if (!run || upstream.get(id)! > (run.finishedAt ?? run.createdAt)) return;
    let base = revisions.get(run.revision);
    if (!base) {
      base = await store.read(plan.notebookId, run.revision);
      revisions.set(run.revision, base);
    }
    if (freshness(source, run, base, id, status).label !== "Current") return;
    for (const name of names) {
      const table = tables.find(t => t.run === run.id && t.name === name);
      if (!table || !await s.artifacts.head(table.key)) return;
    }
    return run.id;
  }

  // A retained table cuts off its whole branch. If multiple consumers use
  // named outputs, all requested siblings must come from one execution.
  const needed = new Set([target]);
  const reuse: Record<string, string> = {};
  for (const step of [...plan.steps].reverse()) {
    const names = (step.outputs.length ? step.outputs.map(o => step.id + "." + o) : [step.id])
      .filter(name => needed.has(name));
    if (step.id !== target) {
      if (!names.length) continue;
      const runId = await retained(step.id, names);
      if (runId) {
        for (const name of names) reuse[name] = runId;
        continue;
      }
    }
    for (const name of Object.values(step.inputs)) needed.add(name);
  }
  if (Object.keys(reuse).length) return reuse;
}

// The stored plan keeps the complete computation and its original inputs.
// Only the worker sees a reduced set of steps and lease-scoped frozen Arrow
// aliases. The host binds each alias to its producer, never to a client key.
export function workerPlan({ reuse, ...plan }: LeasedPlan): RunPlan {
  // Pending jobs may still contain a legacy pin from the previous host.
  plan.inputs = Object.fromEntries(Object.entries(plan.inputs).map(([k, v]) => [k, datasetReference(v)]));
  if (!reuse) return plan;
  const needed = new Set([plan.steps.at(-1)!.id]);
  const inputs: RunPlan["inputs"] = {};
  const steps = [];
  for (const step of [...plan.steps].reverse()) {
    if (!needed.has(step.id)) continue;
    steps.push(step);
    for (const name of Object.values(step.inputs)) {
      if (Object.hasOwn(reuse, name)) inputs[name] = "frozen/" + reuse[name] + "@1";
      else if (Object.hasOwn(plan.inputs, name)) inputs[name] = plan.inputs[name];
      else needed.add(name.split(".")[0]);
    }
  }
  const omit = plan.omit?.filter(name => needed.has(name.split(".")[0]));
  return { ...plan, steps: steps.reverse(), inputs, omit: omit?.length ? omit : undefined };
}
