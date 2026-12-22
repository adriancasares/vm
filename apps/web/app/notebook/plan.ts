import { executionOrder, parseNotebook, resolveFile } from "@models/notebook";
import type { ExecutableBlock, NotebookFiles, RunPlan } from "@models/protocol";

export function blockCode({ entry, files }: NotebookFiles, { source }: ExecutableBlock) {
  if (source.type === "published") throw Error("Load the published artifact first.");
  if (source.type === "inline") return source.code;
  const path = resolveFile(entry, source.path);
  if (!Object.hasOwn(files, path)) throw Error("Missing source file " + path);
  return files[path];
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
  for (const block of order) {
    const { id, language, outputs } = block;
    if ((target && !required.has(id)) || (language !== "sql" && language !== "python")) continue;
    if (language === "sql" && outputs.length > 1) throw Error(id + " needs one SQL output.");
    for (const ref of Object.values(block.inputs)) {
      if (!Object.hasOwn(doc.inputs, ref)) {
        if (!steps.some(step => step.id === ref.split(".")[0])) throw Error(id + " needs a table from " + ref);
        continue;
      }
      const dataset = doc.inputs[ref];
      if (/^files\/[a-zA-Z0-9]{12}@(1|latest)$/.test(dataset)) {
        inputs[ref] = dataset.replace(/@latest$/, "@1");
      } else if (/^models\/president-(2016|2020|2024)-county@(medsl-v20|latest)$/.test(dataset)) {
        inputs[ref] = dataset.replace(/@latest$/, "@medsl-v20");
      } else throw Error("Unavailable dataset " + dataset);
    }
    const code = blockCode(source, block);
    if (!code.trim()) throw Error("Empty source for " + id);
    steps.push({ id, language, code, inputs: block.inputs, outputs });
  }
  return { steps, inputs };
}
