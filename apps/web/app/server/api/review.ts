import { createArtifactNotebook } from "../artifact-notebook";
import { editorPath, viewerPath } from "../../lib/urls";
import { badRequest, forbidden, notFound } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { editSessions } from "../store/edits";
import { DraftConflict } from "../store/store";
import { saveFiles } from "./artifacts";

export async function reviewTarget(s: Services, id: string) {
  const session = await editSessions(s.db).preview(id);
  if (!session?.fork_hash || !session.base_hash) return null;
  const original = await s.store.getArtifact(session.artifact_id);
  if (original?.visibility !== "public" || !original.publishedHash) return null;
  return { original, hash: session.fork_hash, base: session.base_hash, expires: Number(session.expires) };
}

/** Pin the exact revision displayed to the human, even if the agent keeps editing. */
export async function reviewDecision(request: Request, s: Services, id: string) {
  const { user } = await requireUser(request, s, { sessionOnly: true });
  const form = await request.formData();
  const review = await reviewTarget(s, id);
  if (!review) throw notFound("This temporary edit is no longer available.");
  const { original, hash, base } = review;
  const intent = form.get("intent");
  const edits = editSessions(s.db);
  const changed = "The preview changed. Review the latest edit and try again.";
  if (form.get("hash") !== hash) throw new DraftConflict(changed);
  if (intent !== "copy" && user.id !== original.ownerId) throw forbidden("Only the original author can do that.");
  if (intent === "discard") {
    if (!await edits.close(id, hash)) throw new DraftConflict(changed);
    return viewerPath(original.id);
  }
  const source = await edits.source(id, hash);
  if (source === undefined) throw notFound();
  const files = { [original.entry]: source };
  if (intent === "apply") {
    if (original.publishedHash !== base || original.draftHash !== base) {
      throw new DraftConflict("The original changed. Save this edit as a new model to keep both versions.");
    }
    await saveFiles(s, original.id, user.id, files, "Applied temporary edit", base);
    await edits.close(id, hash);
    return editorPath(original.id);
  }
  if (intent !== "copy") throw badRequest("Choose a review action.");
  const copy = await s.store.createArtifact({
    title: original.title, ownerId: user.id, visibility: "private", forkedFrom: original.id,
    entry: original.entry, runtime: original.runtime,
  });
  await createArtifactNotebook(s, copy, files);
  await saveFiles(s, copy.id, user.id, files, "Saved temporary edit", null);
  return editorPath(copy.id);
}
