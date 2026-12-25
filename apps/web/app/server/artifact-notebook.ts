import { serializeNotebook } from "@models/notebook";
import type { ArtifactMeta, ExecutableBlock, NotebookRevision } from "@models/protocol";
import { blockFile, editBlocks } from "../notebook/document-edit";
import { blockCode } from "../notebook/plan";
import { DEFAULTS, validateFiles } from "./api/validate";
import { badRequest, notFound } from "./http";
import { artifactBinding, bindArtifact, localSource } from "./publications";
import type { Services } from "./services";
import { artifactBlock } from "./store/artifact-drafts";
import { newId } from "./store/id";
import { notebooks } from "./store/notebooks";
import { DraftConflict } from "./store/store";

type Files = Record<string, string>;

/** New focused models start with a linked file, so even invalid TSX can
 * be saved without escaping or modifying the user's text. */
export async function createArtifactNotebook(s: Services, artifact: ArtifactMeta, files: Files) {
  const block: ExecutableBlock = {
    id: "main", uid: newId(), language: "tsx", execution: "auto",
    source: { type: "file", path: "./" + artifact.entry }, inputs: {}, outputs: [],
  };
  let entry = "index.notebook.md";
  while (Object.hasOwn(files, entry)) entry = newId() + ".notebook.md";
  const text = serializeNotebook({ inputs: {}, blocks: [block] });
  const source = await notebooks(s.db, artifact.ownerId).save({
    title: artifact.title, entry, files: { ...files, [entry]: text },
  });
  await bindArtifact(s, artifact, source, block);
}

const changed = "This notebook block changed. Open the notebook and review the latest draft.";

/** Apply a focused edit against the latest working revision. Preserve unrelated
 * notebook changes and refuse to overwrite private files through a model grant. */
export async function editArtifactNotebook(s: Services, id: string, owner: string, files: Files,
                                           baseHash?: string | null) {
  const binding = await artifactBinding(s, id);
  if (!binding) return; // Legacy drafts.
  const artifact = await s.store.getArtifact(id);
  if (artifact?.ownerId !== owner) throw notFound();
  if (baseHash !== undefined && baseHash !== artifact.draftHash) throw new DraftConflict(changed);
  const store = notebooks(s.db, owner);
  const source = await store.read(binding.notebookId);
  const target = findBlock(source, binding.uid);
  if (!target) throw new DraftConflict(changed);
  const { doc, block } = target;
  const previous = artifact.draftHash ? await s.store.getRevisionFiles(id, artifact.draftHash) : {};
  const original = blockCode(source, block);
  if (!artifact.draftHash && original === files[artifact.entry]) return;
  if (original !== (previous[artifact.entry] ?? "")) throw new DraftConflict(changed);
  const code = files[artifact.entry]!;
  const next = { ...source.files };
  for (const [path, content] of Object.entries(files)) {
    if (path === artifact.entry) continue;
    if (Object.hasOwn(next, path) && (!Object.hasOwn(previous, path) || previous[path] !== next[path])) {
      throw new DraftConflict("That path is already in use in the notebook.");
    }
    next[path] = content;
  }
  if (original !== code) {
    const path = blockFile(source, block);
    if (path) next[path] = code;
    else {
      const blocks = doc.blocks.map(b => b === block ? { ...block, source: { type: "inline" as const, code } } : b);
      next[source.entry] = editBlocks(source, doc, blocks).files[source.entry]!;
    }
  }
  if (JSON.stringify(next) !== JSON.stringify(source.files)) {
    await store.save({ title: source.title, entry: source.entry, files: validateFiles(next, source.entry) },
      { id: source.id, revision: source.revision, skipArtifact: id });
  }
}

function findBlock(source: NotebookRevision, uid: string) {
  try { return artifactBlock(source, uid); }
  catch { return undefined; } // Drafts can contain invalid Markdown.
}

/** The legacy publish API can request an older source hash. Resolve it to
 * an actual retained notebook revision without moving the working pointer. */
export async function artifactSource(s: Services, artifact: ArtifactMeta, hash: string) {
  const binding = await artifactBinding(s, artifact.id);
  if (!binding) throw notFound();
  const store = notebooks(s.db, artifact.ownerId);
  const files = await s.store.getRevisionFiles(artifact.id, hash);
  const head = await store.read(binding.notebookId);
  const uid = binding.uid;
  if (!findBlock(head, uid)) throw new DraftConflict(changed);
  let source = head;
  while (true) {
    const target = findBlock(source, uid);
    if (target) {
      try {
        if (blockCode(source, target.block) === files[artifact.entry]) return { source, block: target.block };
      } catch { /* This revision may predate the linked source file. */ }
    }
    if (artifact.draftHash === hash) break;
    const prior = await s.db.selectFrom("notebook_revision").select("version")
      .where("id", "=", head.id).where("owner_id", "=", artifact.ownerId)
      .where("version", "<", Number(source.revision)).orderBy("version", "desc").limit(1).executeTakeFirst();
    if (!prior) break;
    source = await store.read(head.id, String(prior.version));
  }
  throw new DraftConflict(changed);
}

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
