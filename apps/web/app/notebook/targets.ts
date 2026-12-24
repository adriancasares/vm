import type { ExecutableBlock, Notebook, Run, Visibility } from "@models/protocol";
import type { NotebookItem } from "../lib/urls";
import { isArtifact, resultNames } from "./plan";

export type Sharing = "full" | "final";
export interface Target {
  kind: "notebook" | "dataset" | "artifact";
  name: string;
  uid?: string;
  output?: string;
  table?: string;
  block?: ExecutableBlock;
}
export interface Listing {
  id: string;
  kind: Target["kind"];
  title: string;
  description: string;
  version: number;
  visibility: Visibility;
  sharing: Sharing;
}
export interface OwnedPublication extends Listing {
  uid: string | null;
  output: string | null;
  revision?: string;
  runId?: string;
  items?: NotebookItem[];
}

export function targets(doc: Notebook) {
  const options: Target[] = [{ kind: "notebook", name: "Entire notebook" }];
  for (const block of doc.blocks) {
    if (block.language === "markdown" || block.language === "clear") continue;
    const { id, uid } = block;
    if (block.language === "input") {
      if (doc.inputs[id]) options.push({ kind: "dataset", name: id, uid, table: id });
    } else if (isArtifact(block)) {
      if (block.source.type !== "published") {
        options.push({ kind: "artifact", name: id, uid, block, table: resultNames(block)[0] });
      }
    } else {
      for (const name of resultNames(block)) {
        options.push({ kind: "dataset", name, uid, block, output: name.split(".")[1], table: name });
      }
    }
  }
  return options;
}

export function matches(p: OwnedPublication, t: Target) {
  return p.kind === t.kind && p.uid === (t.uid ?? null) && p.output === (t.output ?? null);
}

export function exposedTables(doc: Notebook, target: Target, sharing: Sharing) {
  if (sharing === "final") return target.table ? [target.table] : [];
  return [...Object.keys(doc.inputs), ...doc.blocks.flatMap(b =>
    "source" in b && !isArtifact(b) ? resultNames(b) : [])];
}

export function selectedRun(runs: Run[], tables: string[]) {
  if (tables.length) return runs.find(run => run.status === "completed" && tables.every(t => run.outputs.includes(t)));
}

// Include referenced visualizations too. They can be viewed inside the release
// even though they can't be republished as standalone artifacts.
export function notebookItems(doc: Notebook, tables: string[]): NotebookItem[] {
  return [
    ...doc.blocks.flatMap(b => "source" in b && isArtifact(b) ? [{ kind: "artifact" as const, name: b.id }] : []),
    ...tables.map(name => ({ kind: "dataset" as const, name })),
  ];
}
