import type { ArtifactMeta } from "@models/protocol";
import { publishedModule } from "../compiled";
import { handle, notFound } from "../http";
import type { Services } from "../services";
import { getCaller } from "../session";
import { thumbnailKey } from "./presentation";

// Handlers are `(request, services, …params) => Response` so tests can call
// them without React Router or a Workers runtime. Route modules stay thin.
// Artifacts are written by CLI publication only; see artifact-notebook.ts.

/** Public and unlisted artifacts are readable by anyone; private only by the owner. */
export function canRead(artifact: ArtifactMeta, userId: string | null | undefined): boolean {
  return artifact.visibility !== "private" || artifact.ownerId === userId;
}

/** The artifact if `userId` may read it; otherwise 404 (never leaks existence). */
export async function readableArtifact(s: Services, id: string, userId: string | null | undefined) {
  const artifact = await s.store.getArtifact(id);
  if (!artifact || !canRead(artifact, userId)) throw notFound("Artifact not found");
  return artifact;
}

export function getThumbnail(request: Request, s: Services, id: string, image: string) {
  return handle(async () => {
    const caller = await getCaller(request, s);
    const artifact = await readableArtifact(s, id, caller?.user.id);
    if (!artifact.publishedHash || image !== artifact.presentation?.thumbnail) throw notFound();
    const object = await s.artifacts.get(thumbnailKey(id, image));
    if (!object) throw notFound();
    return new Response(await object.arrayBuffer(), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

/** The viewer fetches just the release it saw. Never serve arbitrary stored hashes. */
export async function getPublicPreview(s: Services, id: string, hash: string) {
  const response = await handle(async () => {
    const artifact = await s.store.getArtifact(id);
    if (artifact?.visibility !== "public" || artifact.publishedHash !== hash) throw notFound();
    return Response.json(await publishedModule(s, artifact, hash));
  });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
