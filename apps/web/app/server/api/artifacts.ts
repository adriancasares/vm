import { createArtifactNotebook, editArtifactNotebook } from "../artifact-notebook";
import { artifactBinding, publishBoundArtifact } from "../publications";
import type { ArtifactMeta, Revision } from "@models/protocol";
import { publishedModule } from "../compiled";
import { badRequest, forbidden, handle, notFound, readJson } from "../http";
import type { Services } from "../services";
import { getCaller, requireUser } from "../session";
import { cardDescription, publication, thumbnailKey } from "./presentation";
import { DEFAULTS, LIMITS, optionalString, optionalVisibility, validateFiles, validatePath } from "./validate";

// Handlers are `(request, services, …params) => Response` so tests can call
// them without React Router or a Workers runtime. Route modules stay thin.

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

/** The artifact if `userId` owns it; 404 if they can't see it, 403 if they can but don't own it. */
async function ownedArtifact(s: Services, id: string, userId: string) {
  const artifact = await readableArtifact(s, id, userId);
  if (artifact.ownerId !== userId) throw forbidden("Only the owner can change this artifact");
  return artifact;
}

const CONTENT_TYPES: Record<string, string> = {
  ts: "text/typescript; charset=utf-8",
  tsx: "text/typescript; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  jsx: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  css: "text/css; charset=utf-8",
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  svg: "image/svg+xml",
  csv: "text/csv; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

export function contentTypeFor(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return CONTENT_TYPES[ext] ?? "text/plain; charset=utf-8";
}

export const r2Key = (id: string, hash: string, path: string) => `artifacts/${id}/${hash}/${path}`;

/**
 * Saves a revision (D1) and its files (R2 at `artifacts/{id}/{hash}/{path}`).
 * Keep raw drafts independent of compilation so broken edits remain saveable.
 * The R2 writes come after the D1 save; content addressing makes a retry
 * converge, and existing objects are skipped.
 */
export async function saveFiles(
  s: Services,
  artifactId: string,
  authorId: string,
  files: Record<string, string>,
  message: string | undefined,
  baseHash?: string | null,
): Promise<Revision> {
  await editArtifactNotebook(s, artifactId, authorId, files, baseHash);
  const revision = await s.store.saveRevision(artifactId, authorId, files, message ?? null, baseHash);
  await Promise.all(
    Object.entries(files).map(async ([path, source]) => {
      const key = r2Key(artifactId, revision.hash, path);
      if (await s.artifacts.head(key)) return;
      await s.artifacts.put(key, source, { httpMetadata: { contentType: contentTypeFor(path) } });
    }),
  );
  return revision;
}

/**
 * Validates `body` and creates an artifact owned by `userId`, saving `files`
 * as the first revision when given. Shared by the API and the home page form.
 * Throws `ApiError` (400) on invalid input, before anything is written.
 */
export async function createArtifactFor(s: Services, userId: string, body: Record<string, unknown>, reservedId?: string): Promise<ArtifactMeta> {
  const title = optionalString(body.title, "title", LIMITS.maxTitleLength) ?? DEFAULTS.title;
  const description = cardDescription(body.description);
  const visibility = optionalVisibility(body.visibility) ?? DEFAULTS.visibility;
  const runtime = optionalString(body.runtime, "runtime", 50) ?? DEFAULTS.runtime;
  const entry = body.entry === undefined ? DEFAULTS.entry : validatePath(body.entry, "entry");
  // Validate before creating anything so a bad request leaves no artifact behind.
  const files = body.files === undefined ? undefined : validateFiles(body.files, entry);

  const artifact = await s.store.createArtifact({ reservedId, ownerId: userId, title, description, visibility, runtime, entry });
  await createArtifactNotebook(s, artifact, files ?? { [entry]: "" });
  if (!files) return artifact;
  await saveFiles(s, artifact.id, userId, files, "Initial revision", null);
  return (await s.store.getArtifact(artifact.id))!;
}

/** `POST /api/v1/artifacts` `{ title?, description?, visibility?, runtime?, entry?, files? }` → 201 `ArtifactMeta`. */
export function createArtifact(request: Request, s: Services): Promise<Response> {
  return handle(async () => {
    const { user } = await requireUser(request, s);
    const artifact = await createArtifactFor(s, user.id, await readJson(request));
    return Response.json(artifact, { status: 201 });
  });
}

/**
 * `GET /api/v1/artifacts/:id` → `{ artifact, revisions }`. Non-owners only
 * see the published revision, not drafts.
 */
export function getArtifact(request: Request, s: Services, id: string): Promise<Response> {
  return handle(async () => {
    const caller = await getCaller(request, s);
    const artifact = await readableArtifact(s, id, caller?.user.id);
    const headers = { "Cache-Control": "private, no-store" };
    if (artifact.ownerId === caller?.user.id) {
      const binding = await artifactBinding(s, id);
      const release = binding && {
        notebookId: binding.notebookId, version: binding.version, sharing: binding.sharing, hasInput: binding.hasInput,
      };
      return Response.json({ artifact, release, revisions: await s.store.listRevisions(id) }, { headers });
    }
    // ArtifactMeta.files describes the draft, even after publication.
    const revision = artifact.publishedHash ? await s.store.getRevision(id, artifact.publishedHash) : null;
    return Response.json({
      artifact: { ...artifact, draftHash: null, files: revision?.files ?? [] },
      revisions: revision ? [revision] : [],
    }, { headers });
  });
}

/** `PUT /api/v1/artifacts/:id/files` `{ files, message? }` → `{ hash, artifact }`. */
export function putFiles(request: Request, s: Services, id: string): Promise<Response> {
  return handle(async () => {
    const { user } = await requireUser(request, s);
    const artifact = await ownedArtifact(s, id, user.id);
    const body = await readJson(request);
    const files = validateFiles(body.files, artifact.entry);
    const message = optionalString(body.message, "message", LIMITS.maxMessageLength);
    const baseHash = body.baseHash === null ? null : optionalString(body.baseHash, "baseHash", 64);
    const revision = await saveFiles(s, id, user.id, files, message, baseHash);
    const updated = (await s.store.getArtifact(id))!;
    return Response.json({ hash: revision.hash, artifact: updated });
  });
}

/** `POST /api/v1/artifacts/:id/publish` `{ hash? }` (default: draft) → `ArtifactMeta`. */
export function publishArtifact(request: Request, s: Services, id: string): Promise<Response> {
  return handle(async () => {
    const { user } = await requireUser(request, s);
    const artifact = await ownedArtifact(s, id, user.id);
    const body = await readJson(request);
    const hash = optionalString(body.hash, "hash", 128) ?? artifact.draftHash;
    if (!hash) throw badRequest("Nothing to publish: save files first", "no_revision");
    if (!(await s.store.getRevision(id, hash))) throw notFound(`Revision ${hash} not found`);
    // Owners can still withdraw an old release that no longer compiles.
    if (hash !== artifact.publishedHash || body.visibility !== "private") {
      const result = await publishedModule(s, artifact, hash);
      if (!result.ok) {
        const { file, line, message } = result.diagnostics[0];
        throw badRequest([file, line, message].filter(Boolean).join(" · "), "compile_error");
      }
    }
    const changes = await publication(s, artifact, hash, body);
    const reviewedVersion = typeof body.reviewedVersion === "number" ? body.reviewedVersion : undefined;
    return Response.json(await publishBoundArtifact(s, artifact, hash, changes, reviewedVersion));
  });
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
