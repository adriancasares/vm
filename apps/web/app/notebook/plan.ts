import { datasetRef, executionOrder, parseNotebook, resolveFile } from "@models/notebook";
import type { ExecutableBlock, NotebookFiles, RunPlan } from "@models/protocol";

export function isArtifact(block: ExecutableBlock) {
  return block.language === "tsx" || block.language === "artifact";
}

// A preview consumes a table. It never creates an output of its own.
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

export function hostedInput(ref: string) {
  const pin = datasetRef(ref);
  if (pin) return { kind: "datasets", ...pin };
  const match = /^(files|datasets|frozen)\/([a-zA-Z0-9]{12})@(1|latest)$/.exec(ref);
  if (!match) return;
  const [, kind, id, version] = match;
  if (kind === "frozen" && version !== "1") return;
  return { kind, id, version, table: undefined };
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

/** A targeted run includes its dependencies, never its consumers or unrelated steps. */
export function computation(source: NotebookFiles, target?: string): RunPlan {
  const doc = parseNotebook(source.files[source.entry]);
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
  // A full run also freezes unused inputs for full-notebook publication. A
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
  return { steps, inputs };
}

