import { executionOrder, parseNotebook, resolveFile } from "@models/notebook";
import type { ExecutableBlock, Notebook, NotebookFiles, Run, RunPlan } from "@models/protocol";

export function isArtifact(block: ExecutableBlock) {
  return block.language === "tsx" || block.language === "artifact";
}

// A preview consumes a worker table. It never creates a worker output of its own.
export function resultNames(block: ExecutableBlock) {
  if (isArtifact(block)) return Object.values(block.inputs);
  return block.outputs.length ? block.outputs.map(o => block.id + "." + o) : [block.id];
}

export function blockCode({ entry, files }: NotebookFiles, { source }: ExecutableBlock) {
  if (source.type === "published") throw Error("Load the published artifact first.");
  if (source.type === "inline") return source.code;
  const path = resolveFile(entry, source.path);
  if (!Object.hasOwn(files, path)) throw Error("Missing source file " + path);
  return files[path];
}

export const localRunMessage = 'This notebook runs locally. Use "votermodels run" on your computer. See the notebook guide.';

/** A lookup result never contains storage keys or credentials. */
export type InputStatus = Record<string, string | null>;
export interface InputDetails {
  status: InputStatus;
  labels: Record<string, string>;
}

export function hostedInput(ref: string) {
  const match = /^(files|datasets|frozen)\/([a-zA-Z0-9]{12})@([1-9]\d{0,8}|latest)$/.exec(ref);
  if (!match) return;
  const [, kind, id, version] = match;
  if (kind === "files" && version !== "1" && version !== "latest") return;
  if (kind === "frozen" && version !== "1") return;
  return { kind, id, version };
}

// Read pre-catalog notebooks without rewriting the user's saved source.
export function datasetReference(ref: string) {
  return ref.replace(/^models\/president-(2016|2020|2024)-county@(medsl-v20|latest)$/,
    (_, year, pin) => `datasets/USPres${year}Co@${pin === "latest" ? "latest" : "1"}`);
}

function normalize(value: string) {
  const ref = datasetReference(value);
  if (hostedInput(ref)) return ref.startsWith("files/") ? ref.replace(/@latest$/, "@1") : ref;
  throw Error("Unavailable dataset " + ref);
}

/** References requiring an account-specific visibility or version check. */
export function inputRefs(inputs: RunPlan["inputs"]) {
  return [...new Set(Object.values(inputs).map(datasetReference).filter(hostedInput).map(normalize))];
}

/**
 * A boundary can drop a table produced and consumed above it once its last
 * direct reader is above it too. Leaves and all artifact inputs stay visible.
 * Reading order sets the boundary, never the order the worker runs steps in.
 */
export function intermediates(doc: Notebook, boundary?: string): string[] {
  const produced = new Map<string, number>();
  const lastRead = new Map<string, number>();
  let cut = -1;
  doc.blocks.forEach((block, index) => {
    if (block.language === "clear" && (!boundary || block.id === boundary)) cut = index;
    if (block.language === "input" && doc.inputs[block.id]) produced.set(block.id, index);
    if (!("source" in block)) return;
    const visual = isArtifact(block);
    if (!visual) for (const name of resultNames(block)) produced.set(name, index);
    for (const name of Object.values(block.inputs)) {
      lastRead.set(name, visual ? Infinity : Math.max(index, lastRead.get(name) ?? -1));
    }
  });
  return [...produced.keys()].filter(name => produced.get(name)! < cut && (lastRead.get(name) ?? Infinity) < cut);
}

/** A targeted run includes its dependencies, never its consumers or unrelated steps. */
export function computation(source: NotebookFiles, target?: string): Pick<RunPlan, "inputs" | "steps" | "omit"> {
  return plan(source, parseNotebook(source.files[source.entry]), target);
}

function plan(source: NotebookFiles, doc: Notebook, target?: string) {
  const order = executionOrder(doc);
  const required = new Set(target ? [target] : []);
  if (target && !Object.hasOwn(doc.inputs, target) && !order.some(block => block.id === target)) throw Error("Unknown block " + target);
  for (const block of [...order].reverse()) {
    if (!target || required.has(block.id)) {
      for (const ref of Object.values(block.inputs)) required.add(ref.split(".")[0]);
    }
  }
  const steps: RunPlan["steps"] = [];
  const inputs: RunPlan["inputs"] = {};
  // Run All also freezes unused inputs for full-notebook publication. A
  // targeted run only snapshots data displayed by a view or the input itself.
  const materialize = new Set(target ? [] : Object.keys(doc.inputs));
  if (target && Object.hasOwn(doc.inputs, target)) materialize.add(target);
  for (const id of materialize) inputs[id] = normalize(doc.inputs[id]);
  for (const block of order) {
    const { id, language, outputs } = block;
    if (target && !required.has(id)) continue;
    const visual = isArtifact(block);
    if (visual && Object.keys(block.inputs).length > 1) throw Error(id + " needs a single table.");
    if (language === "sql" && outputs.length > 1) throw Error(id + " needs one SQL output.");
    for (const ref of Object.values(block.inputs)) {
      if (!Object.hasOwn(doc.inputs, ref)) {
        if (!steps.some(step => step.id === ref.split(".")[0])) throw Error(id + " needs a table from " + ref);
        continue;
      }
      if (visual) materialize.add(ref);
      inputs[ref] = normalize(doc.inputs[ref]);
    }
    if (language !== "sql" && language !== "python") continue;
    const code = blockCode(source, block);
    if (!code.trim()) throw Error("Empty source for " + id);
    steps.push({ id, language, code, inputs: block.inputs, outputs });
  }
  // Pass the PyArrow input through directly. A SQL round trip may rename
  // columns, drop schema metadata or coerce unsupported types.
  for (const id of materialize) {
    steps.push({ id, language: "python", code: 'output(inputs["source_table"])', inputs: { source_table: id }, outputs: [] });
  }
  if (Object.keys(inputs).length > 64) throw Error("Use at most 64 inputs per run.");
  const omit = intermediates(doc).filter(name => steps.some(step => step.id === name.split(".")[0])
    && name.split(".")[0] !== target);
  return omit.length ? { steps, inputs, omit } : { steps, inputs };
}

/** The newest run with a retained result. Named siblings can be cleared separately. Expects runs newest first. */
export function resultRun(runs: Run[], block: ExecutableBlock) {
  const names = resultNames(block);
  if (names.length) return runs.find(r => r.status === "completed" && names.some(n => r.outputs.includes(n)));
}

// A storage boundary changes which results survive, never their values.
export function sameComputation(a: ReturnType<typeof computation>, b: ReturnType<typeof computation>) {
  return JSON.stringify(a.steps) === JSON.stringify(b.steps) && JSON.stringify(a.inputs) === JSON.stringify(b.inputs);
}

export interface Freshness { label: "Blocked" | "Uncomputed" | "Current" | "Stale"; error?: string }

/**
 * Compare only this block's transitive computation with its last successful snapshot, `base`.
 * Changing prose, presentation order or an unrelated file doesn't invalidate a table.
 */
export function freshness(source: NotebookFiles, run: Run | undefined, base: NotebookFiles | undefined,
  target: string, status: InputStatus): Freshness {
  let now, doc;
  try {
    doc = parseNotebook(source.files[source.entry]);
    // Only the local CLI can check raw files or verify results for a local notebook.
    if (doc.run === "local") return { label: run ? "Stale" : "Uncomputed" };
    now = plan(source, doc, target);
  }
  catch (e) { return { label: "Blocked", error: (e as Error).message }; }
  const unavailable = inputRefs(now.inputs).filter(ref => status[ref] === null);
  if (unavailable.length) return { label: "Blocked", error: "Unavailable input " + unavailable.join(", ") };
  if (!run) return { label: "Uncomputed" };
  try {
    const sameVersions = Object.entries(now.inputs).every(([alias, ref]) => {
      return !!status[ref] && datasetReference(run.inputs?.[alias] ?? "") === status[ref];
    });
    // A visualization consumes one table. Its own name can change or be
    // introduced after the run without invalidating the underlying data.
    const cell = doc.blocks.find(b => b.language !== "markdown" && b.id === target);
    const upstream = cell && "source" in cell && isArtifact(cell)
      ? resultNames(cell)[0]?.split(".")[0] : target;
    if (base && sameVersions && upstream && sameComputation(computation(base, upstream), now)) {
      return { label: "Current" };
    }
  } catch { /* A new block can reuse the name of an older output. */ }
  return { label: "Stale" };
}
