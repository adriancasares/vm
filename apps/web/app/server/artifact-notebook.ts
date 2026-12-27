import type { ExecutableBlock, NotebookRevision } from "@models/protocol";
import { blockCode } from "../notebook/plan";
import { DEFAULTS, validateFiles } from "./api/validate";
import { badRequest, notFound } from "./http";
import { localSource } from "./publications";
import type { Services } from "./services";
import { DraftConflict } from "./store/store";

const changed = "This notebook block changed. Open the notebook and review the latest draft.";

/** Project just this saved block for compilation and the existing /m viewer.
 * Binding and release visibility are managed by the publication service. */
export async function materializeArtifact(s: Services, source: NotebookRevision, block: ExecutableBlock,
                                           id: string | undefined, title: string, owner: string) {
  if (block.source.type === "published") throw badRequest("Choose a local visualization.");
  const code = blockCode(source, block);
  const entry = DEFAULTS.entry;
  const files = validateFiles({ [entry]: code }, entry);
  if (id) {
    const artifact = await s.store.getArtifact(id);
    if (artifact?.ownerId !== owner) throw notFound();
    if (localSource(source.id)) {
      await s.store.saveRevision(id, owner, files, "Published from local notebook", artifact.draftHash);
      return (await s.store.getArtifact(id))!;
    }
    if (!artifact.draftHash || artifact.files.length !== 1 ||
        (await s.store.getRevisionFiles(id, artifact.draftHash))[artifact.entry] !== code) {
      throw new DraftConflict(changed);
    }
    return artifact;
  }
  const artifact = await s.store.createArtifact({ ownerId: owner, title, visibility: "private", entry, runtime: DEFAULTS.runtime });
  await s.store.saveRevision(artifact.id, owner, files, "Created from notebook", null);
  return (await s.store.getArtifact(artifact.id))!;
}
