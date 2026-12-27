/// <reference types="vite/client" />
import { Buffer } from "node:buffer";
import { parseNotebook } from "@models/notebook";
import tables from "virtual:public-tables";
import releases from "../../../../datasets/public/releases.json";
import { exposedTables, targets } from "../notebook/targets";
import type { Publication, Snapshot } from "./publications";
import type { Services } from "./services";

const sources = import.meta.glob<string>("../../../../datasets/public/*.notebook.md",
  { eager: true, import: "default", query: "?raw" });
const objects = new Map<string, string>();
type DatasetInfo = Pick<Publication, "id" | "title" | "version">;
export const bundled = new Map<string, {
  publication: Publication; snapshot: Snapshot; datasets: Record<string, DatasetInfo>;
}>();

// The public build is a read-only publisher. A fork receives normal frozen
// grants, including the exact inputs used to reproduce the selected table.
for (const { id, title, description, notebook, primary, sha256 } of releases) {
  if (!/^[a-zA-Z0-9]{12}$/.test(id) || bundled.has(id) || tables[primary]?.hash !== sha256) {
    throw Error("Invalid or changed dataset release " + id);
  }
  const entry = notebook + ".notebook.md";
  const source = sources["../../../../datasets/public/" + entry];
  const doc = parseNotebook(source);
  const target = targets(doc).find(t => t.kind === "dataset" && t.name === primary);
  if (!target) throw Error("Missing notebook output " + primary);
  const keys: Record<string, string> = {};
  const datasets: Record<string, DatasetInfo> = {};
  for (const name of exposedTables(doc, target, "full")) {
    const ref = doc.inputs[name];
    const dataset = ref ? releases.find(r => ref === "datasets/" + r.id + "@1")
      : releases.find(r => r.notebook === notebook && r.primary === name);
    if (dataset) datasets[name] = { id: dataset.id, title: dataset.title, version: 1 };
    const table = ref ? dataset?.primary : name;
    if (!table || !Object.hasOwn(tables, table)) throw Error("Missing public table " + name);
    const { hash, bytes } = tables[table];
    const key = "releases/models/" + hash;
    keys[name] = key;
    objects.set(key, bytes);
  }
  bundled.set(id, {
    datasets,
    publication: { id, kind: "dataset", title, description, version: 1, visibility: "public", sharing: "full",
      owner_id: "system:models", notebook_id: notebook, uid: null, output: null, updated_at: 0 },
    snapshot: { source: { entry, files: { [entry]: source } }, tables: keys, primary, visibility: "public", sharing: "full" },
  });
}

export async function hasTableObject(s: Services, key: string) {
  return objects.has(key) || !!await s.artifacts.head(key);
}

export async function readTableObject(s: Services, key: string) {
  const bytes = objects.get(key);
  if (!bytes) return s.artifacts.get(key);
  const { gunzipSync } = await import("fflate");
  return { arrayBuffer: async () => gunzipSync(Buffer.from(bytes, "base64")).slice().buffer };
}
