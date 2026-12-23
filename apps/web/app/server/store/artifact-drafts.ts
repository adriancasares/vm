import { parseNotebook } from "@models/notebook";
import type { ExecutableBlock, NotebookRevision } from "@models/protocol";
import type { Kysely } from "kysely";
import { blockCode } from "../../notebook/plan";
import type { Database } from "./schema";
import { createStore, DraftConflict, hashFiles } from "./store";

export function artifactBlock(source: NotebookRevision, uid: string) {
  const doc = parseNotebook(source.files[source.entry]);
  const block = doc.blocks.find((b): b is ExecutableBlock =>
    (b.language === "artifact" || b.language === "tsx") && b.uid === uid);
  if (block && block.source.type !== "published") return { doc, block };
}

/** The artifact draft is a projection of one block. Never project the whole
 * notebook file tree into the artifact editor or a scoped model token. */
export async function syncNotebookArtifacts(db: Kysely<Database>, owner: string, source: NotebookRevision,
                                            skipArtifact?: string) {
  const bindings = await db.selectFrom("publication").select(["id", "uid"])
    .where("owner_id", "=", owner).where("notebook_id", "=", source.id)
    .where("kind", "=", "artifact").execute();
  const store = createStore(db);
  for (const { id, uid } of bindings) {
    if (!uid || id === skipArtifact) continue;
    const artifact = await store.getArtifact(id);
    if (artifact?.ownerId !== owner) continue;
    let code: string;
    try {
      const target = artifactBlock(source, uid);
      if (!target) continue;
      code = blockCode(source, target.block);
    } catch {
      // The owner can keep editing invalid Markdown and missing references.
      continue;
    }
    const files = { [artifact.entry]: code };
    for (const path of artifact.files) {
      if (path !== artifact.entry && Object.hasOwn(source.files, path)) files[path] = source.files[path]!;
    }
    if (await hashFiles(files) === artifact.draftHash) continue;
    const head = await db.selectFrom("notebook_revision").select("version")
      .where("id", "=", source.id).where("owner_id", "=", owner)
      .orderBy("version", "desc").limit(1).executeTakeFirst();
    if (String(head?.version) !== source.revision) return;
    try {
      await store.saveRevision(id, owner, files, "Updated in notebook", artifact.draftHash);
    } catch (error) {
      if (!(error instanceof DraftConflict)) throw error;
      // A newer notebook save is already projecting its own changes.
    }
  }
}
