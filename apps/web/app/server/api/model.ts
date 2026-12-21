import { z } from "zod";
import { bearerToken } from "../auth";
import { type EditSession, editSessions } from "../store/edits";
import { DraftConflict } from "../store/store";
import { editHeaders, editTarget } from "./edit";
import { ApiError, badRequest, forbidden, handle, methodNotAllowed, notFound, readJson } from "../http";
import type { Services } from "../services";
import { createArtifactFor, saveFiles } from "./artifacts";
import { type Grant, requireGrant } from "./keys";
import { DEFAULTS, LIMITS, validateFiles } from "./validate";

const files = z.record(z.string(), z.string()).describe("Relative paths mapped to complete UTF-8 file contents.");
export const createInput = z.strictObject({
  title: z.string().trim().min(1).max(LIMITS.maxTitleLength),
  files: files.describe("Include model.tsx with a default React component export."),
});
export const saveInput = z.strictObject({
  baseHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().describe("The draft hash returned by read_model."),
  files, message: z.string().max(LIMITS.maxMessageLength).optional(),
});

/** Both transports derive the target only from the verified credential. */
export function modelActions(s: Services, grant: Grant, session?: EditSession) {
  const { ownerId, artifactId, scope } = grant;
  const edits = editSessions(s.db);
  const fork = session?.fork_hash ? session : null;
  const id = fork?.id ?? artifactId;

  async function current() {
    const model = await s.store.getArtifact(artifactId);
    if (!model && scope === "create") return null;
    if (model?.ownerId !== ownerId) throw notFound("Model unavailable");
    return model;
  }

  async function source(entry: string, hash: string | null) {
    if (!hash) return {};
    if (!fork) return s.store.getRevisionFiles(artifactId, hash);
    const text = await edits.source(id, hash);
    if (text === undefined) throw notFound("Revision unavailable");
    return { [entry]: text };
  }

  async function prepare(input: unknown) {
    if (scope === "read") throw forbidden("This token is read-only.");
    const body = saveInput.safeParse(input);
    if (!body.success) throw badRequest("Provide baseHash, files and an optional message.");
    const model = await current();
    if (!model) throw badRequest("Create the model first.");
    const { baseHash, files: changes, message } = body.data;
    if (!Object.keys(changes).length) throw badRequest("Provide at least one file.");
    const hash = fork?.fork_hash ?? model.draftHash;
    if (hash !== baseHash) throw new DraftConflict("The draft changed. Read again before saving.");
    const previous = await source(model.entry, hash);
    const files = validateFiles({ ...previous, ...changes }, model.entry);
    if (session && Object.keys(files).length !== 1) throw badRequest("Edit the single entry file only.");
    if (fork && !await edits.consume(id)) {
      throw new ApiError(429, "edit_limit", "Temporary edit limit reached. Save the preview to your account to continue.");
    }
    return { files, entry: model.entry, baseHash, message };
  }

  return {
    async read(revision?: string) {
      const model = await current();
      if (!model) return { scope, created: false, entry: DEFAULTS.entry };
      if (revision && !fork) throw forbidden("Only temporary copies expose earlier edits.");
      const { title, entry } = model;
      const draftHash = fork?.fork_hash ?? model.draftHash;
      const files = await source(entry, revision ?? draftHash);
      return { id, title, entry, scope, created: true, draftHash, publishedHash: fork ? null : model.publishedHash, files,
        ...(fork && { revisions: (await edits.history(id)).map(row => row.hash), revision: revision ?? draftHash }) };
    },
    async create(input: unknown) {
      if (scope !== "create") throw forbidden("This token cannot create models.");
      const body = createInput.safeParse(input);
      if (!body.success) throw badRequest("Provide only title and files including model.tsx.");
      const model = await createArtifactFor(s, ownerId, body.data, id);
      return { id, title: model.title, draftHash: model.draftHash };
    },
    async validate(input: unknown) {
      const { files, entry } = await prepare(input);
      const { compile } = await import("@models/compile");
      const result = await compile(files, { entry });
      return result.ok ? { ok: true, usedExports: result.usedExports } : result;
    },
    async save(input: unknown) {
      const { files, entry, baseHash, message } = await prepare(input);
      const draftHash = fork
        ? await edits.save(id, baseHash!, entry, files[entry]!)
        : (await saveFiles(s, id, ownerId, files, message, baseHash)).hash;
      return { id, draftHash };
    },
  };
}

export async function sessionActions(s: Services, row?: EditSession) {
  const { model, session } = await editTarget(s, row);
  return modelActions(s, { ownerId: model.ownerId, artifactId: model.id, scope: "edit" }, session);
}

export function modelApi(request: Request, s: Services, validate = false) {
  return handle(async () => {
    const key = bearerToken(request.headers);
    const model = key?.startsWith("mdl_edit_")
      ? await sessionActions(s, await editSessions(s.db).byToken(key))
      : modelActions(s, await requireGrant(request, s));
    const headers = editHeaders;
    if (validate) {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return Response.json(await model.validate(await readJson(request)), { headers });
    }
    switch (request.method) {
      case "GET": {
        const revision = new URL(request.url).searchParams.get("revision") ?? undefined;
        return Response.json(await model.read(revision), { headers });
      }
      case "POST": return Response.json(await model.create(await readJson(request)), { status: 201, headers });
      case "PATCH": return Response.json(await model.save(await readJson(request)), { headers });
      default: return methodNotAllowed("GET, POST, PATCH");
    }
  });
}
