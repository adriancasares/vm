import { z } from "zod";
import { badRequest, forbidden, handle, methodNotAllowed, notFound, readJson } from "../http";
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
export function modelActions(s: Services, grant: Grant) {
  const { ownerId, artifactId: id, scope } = grant;
  async function current() {
    const model = await s.store.getArtifact(id);
    if (!model && scope === "create") return null;
    if (model?.ownerId !== ownerId) throw notFound("Model unavailable");
    return model;
  }

  return {
    async read() {
      const model = await current();
      if (!model) return { scope, created: false, entry: DEFAULTS.entry };
      const { title, entry, draftHash, publishedHash } = model;
      const files = draftHash ? await s.store.getRevisionFiles(id, draftHash) : {};
      return { id, title, entry, scope, created: true, draftHash, publishedHash, files };
    },
    async create(input: unknown) {
      if (scope !== "create") throw forbidden("This token cannot create models.");
      const body = createInput.safeParse(input);
      if (!body.success) throw badRequest("Provide only title and files including model.tsx.");
      const model = await createArtifactFor(s, ownerId, body.data, id);
      return { id, title: model.title, draftHash: model.draftHash };
    },
    async save(input: unknown) {
      if (scope === "read") throw forbidden("This token is read-only.");
      const body = saveInput.safeParse(input);
      if (!body.success) throw badRequest("Provide baseHash, files and an optional message.");
      const model = await current();
      if (!model) throw badRequest("Create the model first.");
      const { baseHash, files: changes, message } = body.data;
      if (!Object.keys(changes).length) throw badRequest("Provide at least one file.");
      const previous = model.draftHash ? await s.store.getRevisionFiles(id, model.draftHash) : {};
      const files = validateFiles({ ...previous, ...changes }, model.entry);
      const revision = await saveFiles(s, id, ownerId, files, message, baseHash);
      return { id, draftHash: revision.hash };
    },
  };
}

export function modelApi(request: Request, s: Services) {
  return handle(async () => {
    const model = modelActions(s, await requireGrant(request, s));
    const headers = { "Cache-Control": "private, no-store" };
    switch (request.method) {
      case "GET": return Response.json(await model.read(), { headers });
      case "POST": return Response.json(await model.create(await readJson(request)), { status: 201, headers });
      case "PATCH": return Response.json(await model.save(await readJson(request)), { headers });
      default: return methodNotAllowed("GET, POST, PATCH");
    }
  });
}
