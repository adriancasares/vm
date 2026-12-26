import { bundled } from "./catalog";
import type { Selectable } from "kysely";
import { parseNotebook, resolveFile, serializeNotebook } from "@models/notebook";
import type { ArtifactMeta, CliManifest, ExecutableBlock, Notebook, NotebookFiles, NotebookRevision, Visibility } from "@models/protocol";
import { artifactSource } from "./artifact-notebook";
import { notebookItems, targets } from "../notebook/targets";
import { blockCode } from "../notebook/plan";
import { badRequest, notFound } from "./http";
import type { Services } from "./services";
import { newId } from "./store/id";
import type { Database } from "./store/schema";
import { DraftConflict, type PublishChanges } from "./store/store";

export type Publication = Selectable<Database["publication"]>;
// Local source IDs cannot collide with the twelve-character IDs of editable notebooks.
export const localSource = (id: string) => id.startsWith("local:");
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

export async function bindArtifact(s: Services, artifact: ArtifactMeta, notebook: NotebookRevision, block: ExecutableBlock) {
  if (!block.uid) throw badRequest("Save the notebook before publishing.");
  await s.db.insertInto("publication").values({
    id: artifact.id, owner_id: artifact.ownerId, notebook_id: notebook.id, uid: block.uid,
    title: artifact.title, description: artifact.presentation?.description ?? "", kind: "artifact",
    sharing: "final", visibility: "private", version: 0, output: null, updated_at: Date.now(),
  }).execute();
}

export async function artifactRelease(s: Services, id: string) {
  const p = await publicationById(s, id);
  if (p?.kind !== "artifact" || !p.uid) return;
  return { p: { ...p, uid: p.uid }, snapshot: await readSnapshot(s, p) };
}

export async function artifactBinding(s: Services, id: string) {
  const binding = await artifactRelease(s, id);
  if (!binding) return;
  const { p, snapshot } = binding;
  return { notebookId: p.notebook_id, uid: p.uid, version: p.version, sharing: p.sharing,
    hasInput: !!snapshot?.primary };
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

export async function publishBoundArtifact(s: Services, artifact: ArtifactMeta, hash: string,
  changes: PublishChanges, reviewedVersion?: number) {
  const p = await publicationById(s, artifact.id);
  if (!p) return s.store.publish(artifact.id, hash, changes);
  if (p.owner_id !== artifact.ownerId || p.kind !== "artifact") throw notFound();
  const visibility = changes.visibility ?? artifact.visibility;
  if (visibility === "private" && artifact.publishedHash === hash) {
    await withdraw(s, p);
    return s.store.publish(p.id, hash, changes);
  }
  if (p.sharing === "full") throw badRequest("Review and update this full release in the notebook.");
  const last = await readSnapshot(s, p);
  if (last?.primary && reviewedVersion !== p.version) throw conflict();
  const { source, block } = await artifactSource(s, artifact, hash);
  if (!!last?.primary !== !!Object.keys(block.inputs).length) throw badRequest("Review changed inputs in the notebook.");
  const primary = last?.primary ? frozenAlias(block) : undefined;
  const snapshot: Snapshot = {
    source: project(source, false, block, primary),
    tables: primary && last?.primary ? { [primary]: last.tables[last.primary] } : {},
    primary, runId: last?.runId, hash, visibility, sharing: "final",
  };
  await advance(s, { ...p, title: changes.title ?? artifact.title,
    description: (changes.presentation ?? artifact.presentation)?.description ?? "" }, source.revision, snapshot);
  return s.store.publish(artifact.id, hash, changes);
}

export async function withdraw(s: Services, p: Publication) {
  const row = await s.db.updateTable("publication").set({ visibility: "private" })
    .where("id", "=", p.id).where("version", "=", p.version).returning("id").executeTakeFirst();
  if (!row) throw conflict();
}
