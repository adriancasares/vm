import type { ExecutableBlock, NotebookFiles } from "@models/protocol";
import { blockCode } from "../notebook/plan";
import { DEFAULTS, validateFiles } from "./api/validate";
import { badRequest, notFound } from "./http";
import type { Services } from "./services";

/** Project just this saved block for compilation and the existing /m viewer.
 * Binding and release visibility are managed by the publication service. */
export async function materializeArtifact(s: Services, source: NotebookFiles, block: ExecutableBlock,
                                           id: string | undefined, title: string, owner: string) {
  if (block.source.type === "published") throw badRequest("Choose a local visualization.");
  const code = blockCode(source, block);
  const entry = DEFAULTS.entry;
  const files = validateFiles({ [entry]: code }, entry);
  if (id) {
    const artifact = await s.store.getArtifact(id);
    if (artifact?.ownerId !== owner) throw notFound();
    await s.store.saveRevision(id, owner, files, "Published from local notebook", artifact.draftHash);
    return (await s.store.getArtifact(id))!;
  }
  const artifact = await s.store.createArtifact({ ownerId: owner, title, visibility: "private", entry, runtime: DEFAULTS.runtime });
  await s.store.saveRevision(artifact.id, owner, files, "Created from notebook", null);
  return (await s.store.getArtifact(artifact.id))!;
}
