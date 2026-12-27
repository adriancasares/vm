import { bundled } from "./catalog";
import type { Selectable } from "kysely";
import { parseNotebook, resolveFile, serializeNotebook } from "@models/notebook";
import type { CliManifest, ExecutableBlock, Notebook, NotebookFiles, NotebookRevision, Visibility } from "@models/protocol";
import { notebookItems, targets } from "../notebook/targets";
import { blockCode } from "../notebook/plan";
import { badRequest } from "./http";
import type { Services } from "./services";
import { newId } from "./store/id";
import type { Database } from "./store/schema";
import { DraftConflict } from "./store/store";

export type Publication = Selectable<Database["publication"]>;
// Local source IDs cannot collide with the twelve-character IDs of the retired hosted notebooks.
export const localSource = (id: string) => id.startsWith("local:");
// Early CLI releases were stored against a hosted draft. Their manifest still identifies them.
export const fromCli = (p: Pick<Publication, "notebook_id">, snapshot?: Snapshot) =>
  localSource(p.notebook_id) || !!snapshot?.manifest;
export interface Snapshot {
  manifest?: CliManifest;
  source: NotebookFiles;
  tables: Record<string, string>; // public name -> immutable Arrow object, never sent to clients
  tableBytes?: Record<string, number>;
  primary?: string;
  hash?: string;
  visibility: Visibility;
  sharing: Publication["sharing"];
  runId?: string;
}

// Full releases can open on a result. List its siblings from the same frozen
// snapshot, excluding the result already served at the main URL.
export function otherResults(p: Publication, snapshot: Snapshot) {
  if (snapshot.sharing !== "full") return [];
  const { source, tables } = snapshot;
  const doc = parseNotebook(source.files[source.entry]);
  const primary = p.kind === "dataset" ? snapshot.primary
    : p.kind === "artifact" ? targets(doc).find(t => t.kind === "artifact" && t.uid === p.uid)?.name : undefined;
  return notebookItems(doc, Object.keys(tables)).filter(item => item.kind !== p.kind || item.name !== primary);
}

export async function publicationById(s: Services, id: string) {
  const release = bundled.get(id);
  if (release) return release.publication;
  return s.db.selectFrom("publication").selectAll().where("id", "=", id).executeTakeFirst();
}

export async function readSnapshot(s: Services, p: Publication, version = p.version) {
  if (!Number.isSafeInteger(version) || version < 1 || version > p.version) return;
  const release = bundled.get(p.id);
  if (release) return release.snapshot;
  const row = await s.db.selectFrom("publication_release").select("snapshot")
    .where("publication_id", "=", p.id).where("version", "=", version).executeTakeFirst();
  if (row) return JSON.parse(row.snapshot) as Snapshot;
}

export async function resolveDataset(s: Services, owner: string | undefined, id: string, version: string, kind = "datasets") {
  if (kind === "frozen") {
    if (!owner || version !== "1") return;
    const row = await s.db.selectFrom("frozen_input").select("object_key")
      .where("id", "=", id).where("owner_id", "=", owner).executeTakeFirst();
    if (row) return { version: 1, key: row.object_key };
    return;
  }
  const p = await publicationById(s, id);
  if (!p || p.kind !== "dataset" || (p.visibility === "private" && p.owner_id !== owner)) return;
  const number = version === "latest" ? p.version : Number(version);
  const snapshot = await readSnapshot(s, p, number);
  // A later public release must never open an older private version.
  if (!snapshot?.primary || (snapshot.visibility === "private" && p.owner_id !== owner)) return;
  return { version: number, key: snapshot.tables[snapshot.primary], title: p.title };
}

export async function artifactRelease(s: Services, id: string) {
  const p = await publicationById(s, id);
  if (p?.kind !== "artifact" || !p.uid) return;
  return { p: { ...p, uid: p.uid }, snapshot: await readSnapshot(s, p) };
}

export function frozenAlias(block?: ExecutableBlock) {
  return block?.id === "result" ? "data" : "result";
}

// A release is a projection, never another editable notebook. Only referenced
// files cross this boundary. Replace live input identities with local placeholders.
export function project(source: NotebookFiles, full: boolean, block?: ExecutableBlock, table?: string): NotebookFiles {
  const files: Record<string, string> = {};
  let doc: Notebook;
  let entry: string;
  if (full) {
    entry = source.entry;
    doc = parseNotebook(source.files[entry]);
    for (const alias of Object.keys(doc.inputs)) doc.inputs[alias] = "frozen/" + newId() + "@1";
    for (const cell of doc.blocks) {
      if (!("source" in cell) || cell.source.type !== "file") continue;
      const path = resolveFile(entry, cell.source.path);
      if (path === entry || path.endsWith(".models-origin.json")) throw badRequest("Choose a separate source file.");
      files[path] = blockCode(source, cell);
    }
  } else {
    entry = "index.notebook.md";
    doc = { blocks: [], inputs: {} };
    const alias = frozenAlias(block);
    if (table) {
      doc.inputs[alias] = "frozen/" + newId() + "@1";
      doc.blocks.push({ language: "input", id: alias });
    }
    if (block) {
      const inputs: Record<string, string> = {};
      if (table) inputs[Object.keys(block.inputs)[0] ?? alias] = alias;
      files["model.tsx"] = blockCode(source, block);
      doc.blocks.push({ ...block, inputs, source: { type: "file", path: "./model.tsx" } });
    }
  }
  files[entry] = serializeNotebook(doc);
  return { entry, files };
}

const conflict = () => new DraftConflict("This publication changed. Reopen Publish and review the new version.");

// D1 has no multi-statement transactions. Reserve the next version by unique
// insert. Only the winner can expose it, and readers never go past the head.
export async function advance(s: Services, p: Publication, revision: string, snapshot: Snapshot) {
  const version = p.version + 1;
  const now = Date.now();
  const release = await s.db.insertInto("publication_release").values({
    publication_id: p.id, version, revision, snapshot: JSON.stringify(snapshot), created_at: now,
  }).onConflict(c => c.columns(["publication_id", "version"]).doNothing()).returning("version").executeTakeFirst();
  if (!release) throw conflict();
  const updated = await s.db.updateTable("publication").set({
    title: p.title, description: p.description, sharing: snapshot.sharing,
    uid: p.uid, output: p.output,
    visibility: snapshot.visibility, version, updated_at: now,
  }).where("id", "=", p.id).where("version", "=", p.version).returningAll().executeTakeFirst();
  if (!updated) throw conflict();
  return updated;
}

export async function withdraw(s: Services, p: Publication) {
  const row = await s.db.updateTable("publication").set({ visibility: "private" })
    .where("id", "=", p.id).where("version", "=", p.version).returning("id").executeTakeFirst();
  if (!row) throw conflict();
}
