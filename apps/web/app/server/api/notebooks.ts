import { ApiError, badRequest, handle, methodNotAllowed, readBytes } from "../http";
import { requireUser } from "../session";
import type { Services } from "../services";
import { notebooks } from "../store/notebooks";
import { inputDetails } from "./request-run";
import { stateIcon } from "./presentation";
import { LIMITS, optionalString, validateFiles, validatePath } from "./validate";

export function notebookApi(request: Request, s: Services, id?: string) {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const store = notebooks(s.db, user.id);
    const headers = { "Cache-Control": "private, no-store" };
    if (request.method === "GET") {
      const query = new URL(request.url).searchParams;
      if (!id && query.has("input")) {
        const details = await inputDetails(s, user.id, query.getAll("input"));
        return Response.json(query.has("labels") ? details : details.status, { headers });
      }
      if (!id && query.has("check")) {
        const ids = query.getAll("check");
        if (ids.length > 64 || ids.some(value => !/^[a-zA-Z0-9]{12}$/.test(value))) throw badRequest("Invalid file IDs.");
        return Response.json(await s.store.datasets.unavailable(ids, user.id), { headers });
      }
      if (id && query.has("head")) return Response.json(await store.head(id), { headers });
      const revision = query.get("revision") ?? undefined;
      return Response.json(id ? await store.read(id, revision) : await store.list(), { headers });
    }
    const avatar = id && request.method === "PATCH";
    if (!avatar && request.method !== (id ? "PUT" : "POST")) return methodNotAllowed(id ? "GET, PUT, PATCH" : "GET, POST");
    const bytes = await readBytes(request, LIMITS.maxTotalBytes + 16384,
      () => new ApiError(413, "too_large", "Notebook source exceeds the size limit."));
    let body;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw badRequest("Invalid notebook JSON."); }
    if (avatar) {
      await store.setIcon(id, stateIcon(body?.icon));
      return new Response(null, { status: 204, headers });
    }
    const entry = validatePath(body?.entry, "entry");
    if (!entry.endsWith(".notebook.md")) throw badRequest("Select a .notebook.md entry.");
    const files = validateFiles(body.files, entry);
    if (Object.hasOwn(body.files, "__proto__")) throw badRequest("Invalid filename.");
    const title = optionalString(body.title, "title", LIMITS.maxTitleLength)?.trim() || entry;
    if (id && typeof body.revision !== "string") throw badRequest("Supply the revision you edited.");
    // Keep invalid Markdown drafts editable. Only a validated plan may enter the queue.
    const snapshot = await store.save({ title, entry, files }, id
      ? { id, revision: body.revision, replace: body.replace === true } : undefined);
    return Response.json(snapshot, { headers, status: id ? 200 : 201 });
  });
}
