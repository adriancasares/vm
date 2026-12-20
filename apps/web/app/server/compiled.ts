import type { CompileResult } from "@models/compile";
import type { ArtifactMeta } from "@models/protocol";
import type { Services } from "./services";

/** Source hashes identify revisions even when the source cannot compile. */
export async function compileRevision(s: Services, artifact: ArtifactMeta, hash: string) {
  const { compile } = await import("@models/compile");
  const files = await s.store.getRevisionFiles(artifact.id, hash);
  return compile(files, { entry: artifact.entry });
}

// No author-controlled filename can collide with the host's emitted module.
export const compiledKey = (id: string, hash: string) => `compiled/v1/${id}/${hash}.json`;

/**
 * Only call after checking ownership for publication or visibility for reads.
 * The host writes the entire successful result before moving published_hash.
 * Reading a pre-compiler publication also fills its missing object.
 */
export async function publishedModule(s: Services, artifact: ArtifactMeta, hash: string): Promise<CompileResult> {
  const key = compiledKey(artifact.id, hash);
  const object = await s.artifacts.get(key);
  if (object) return JSON.parse(new TextDecoder().decode(await object.arrayBuffer()));

  const result = await compileRevision(s, artifact, hash);
  if (result.ok) {
    await s.artifacts.put(key, JSON.stringify(result), { httpMetadata: { contentType: "application/json" } });
  }
  return result;
}
