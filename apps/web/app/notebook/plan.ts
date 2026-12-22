import { executionOrder, parseNotebook, resolveFile } from "@models/notebook";
import type { ExecutableBlock, NotebookFiles, Run, RunPlan } from "@models/protocol";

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

export function fileIds(inputs: RunPlan["inputs"]) {
  return [...new Set(Object.values(inputs).flatMap(ref => {
    const match = /^files\/([a-zA-Z0-9]{12})@(1|latest)$/.exec(ref);
    return match ? [match[1]] : [];
  }))];
}

/** A targeted run includes its dependencies, never its consumers or unrelated steps. */
export function computation(source: NotebookFiles, target?: string): Pick<RunPlan, "inputs" | "steps"> {
  const doc = parseNotebook(source.files[source.entry]);
  const order = executionOrder(doc);
  const required = new Set(target ? [target] : []);
  if (target && !order.some(block => block.id === target)) throw Error("Unknown block " + target);
  for (const block of [...order].reverse()) {
    if (!target || required.has(block.id)) {
      for (const ref of Object.values(block.inputs)) required.add(ref.split(".")[0]);
    }
  }
  const steps: RunPlan["steps"] = [];
  const inputs: RunPlan["inputs"] = {};
  const materialize = new Set<string>();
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
      const dataset = doc.inputs[ref];
      if (/^files\/[a-zA-Z0-9]{12}@(1|latest)$/.test(dataset)) {
        inputs[ref] = dataset.replace(/@latest$/, "@1");
      } else if (/^models\/president-(2016|2020|2024)-county@(medsl-v20|latest)$/.test(dataset)) {
        inputs[ref] = dataset.replace(/@latest$/, "@medsl-v20");
      } else throw Error("Unavailable dataset " + dataset);
    }
    if (language !== "sql" && language !== "python") continue;
    const code = blockCode(source, block);
    if (!code.trim()) throw Error("Empty source for " + id);
    steps.push({ id, language, code, inputs: block.inputs, outputs });
  }
  // A view can consume a dataset directly. Save a single Arrow snapshot per
  // alias after the user's steps so other readers see the original input.
  for (const id of materialize) {
    steps.push({ id, language: "sql", code: "SELECT * FROM source_table", inputs: { source_table: id }, outputs: [] });
  }
  if (fileIds(inputs).length > 64) throw Error("Use at most 64 public files per run.");
  return { steps, inputs };
}

/** The newest run holding every table a block shows. Expects runs newest first. */
export function resultRun(runs: Run[], block: ExecutableBlock) {
  const names = resultNames(block);
  if (names.length) return runs.find(r => r.status === "completed" && names.every(n => r.outputs.includes(n)));
}

export interface Freshness { label: "Blocked" | "Uncomputed" | "Current" | "Stale"; error?: string }

/**
 * Compare only this block's transitive computation with its last successful snapshot, `base`.
 * Changing prose, presentation order or an unrelated file doesn't invalidate a table.
 */
export function freshness(source: NotebookFiles, run: Run | undefined, base: NotebookFiles | undefined,
  target: string, missing: string[]): Freshness {
  let now;
  try { now = computation(source, target); }
  catch (e) { return { label: "Blocked", error: (e as Error).message }; }
  const unavailable = fileIds(now.inputs).filter(id => missing.includes(id));
  if (unavailable.length) return { label: "Blocked", error: "Unavailable public file " + unavailable.join(", ") };
  if (!run) return { label: "Uncomputed" };
  try {
    const sameVersions = Object.entries(now.inputs).every(([alias, ref]) => run.inputs?.[alias] === ref);
    if (base && sameVersions && JSON.stringify(computation(base, target)) === JSON.stringify(now)) {
      return { label: "Current" };
    }
  } catch { /* A new block can reuse the name of an older output. */ }
  return { label: "Stale" };
}
