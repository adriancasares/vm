import { fileLimit } from "../../lib/datasets";
import { parseTable } from "../../lib/table";
import { ApiError, badRequest, handle, notFound, readJson } from "../http";
import type { Services } from "../services";
import { getCaller, requireUser } from "../session";

const key = (id: string) => "datasets/" + id;
const tooLarge = () => new ApiError(413, "file_limit", "Each file must be 10 MiB or smaller.");

// Bound the request even if the client omits Content-Length.
async function readFile(request: Request, limit = fileLimit) {
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw badRequest("Choose a file.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

export function uploadDataset(request: Request, s: Services) {
  return handle(async () => {
    const { user } = await requireUser(request, s);
    const name = new URL(request.url).searchParams.get("name")?.trim();
    if (!name || name.length > 200 || /[\\/\x00-\x1f\x7f]/.test(name) || !/^.+\.(csv|json)$/i.test(name)) {
      throw badRequest("Choose a CSV or JSON file with a name of 200 characters or fewer.");
    }
    const bytes = await readFile(request);
    let table;
    try { table = parseTable(name, bytes, 0); }
    catch (error) { throw badRequest(error instanceof Error ? error.message : "Invalid dataset."); }
    const store = s.store.datasets;
    const id = await store.reserve(user.id, { name, bytes: bytes.byteLength, rows: table.total, columns: table.columns.length });
    if (!id) throw new ApiError(413, "storage_limit", "This upload would exceed your 100 MiB storage limit.");
    try {
      await s.artifacts.put(key(id), bytes, { httpMetadata: { contentType: "application/octet-stream" } });
      return Response.json(await store.finish(user.id, id), { status: 201 });
    } catch (error) {
      await s.artifacts.delete(key(id));
      await store.remove(user.id, id);
      throw error;
    }
  });
}

export function downloadDataset(request: Request, s: Services, id: string) {
  return handle(async () => {
    const caller = await getCaller(request, s);
    const item = await s.store.datasets.get(id, caller?.user.id);
    if (!item) throw notFound();
    const object = await s.artifacts.get(key(id));
    if (!object) throw notFound();
    return new Response(await object.arrayBuffer(), { headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(item.file.name).replaceAll("'", "%27"),
      "X-Content-Type-Options": "nosniff",
    } });
  });
}

export function changeDataset(request: Request, s: Services, id: string) {
  return handle(async () => {
    const { user } = await requireUser(request, s);
    const store = s.store.datasets;
    if (request.method === "DELETE") {
      if (!(await store.get(id, user.id))?.mine) throw notFound();
      await s.artifacts.delete(key(id));
      await store.remove(user.id, id);
      return new Response(null, { status: 204 });
    }
    const { status } = await readJson(request);
    if (status !== "private" && status !== "public") throw badRequest("Choose public or private.");
    const file = await store.visibility(user.id, id, status);
    if (!file) throw notFound();
    return Response.json(file);
  });
}

export function issueInput(request: Request, s: Services, id: string) {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const ticket = await s.store.datasets.issueInput(user.id, id);
    if (!ticket) throw notFound();
    return new Response(ticket, { headers: { "Cache-Control": "no-store" } });
  });
}

// The opaque sandbox fetches bytes directly. Never consult ambient credentials
// here, even on a request from a signed-in owner.
export function readInput(request: Request, s: Services, id: string) {
  return handle(async () => {
    const store = s.store.datasets;
    const file = request.method === "POST" && id === "selected"
      ? await store.consumeInput(new TextDecoder().decode(await readFile(request, 32)))
      : (await store.get(id))?.file;
    if (!file) throw notFound();
    const object = await s.artifacts.get(key(file.id));
    if (!object) throw notFound();
    return new Response(await object.arrayBuffer(), { headers: {
      "Cache-Control": "private, no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "X-Table-Format",
      "X-Table-Format": /\.csv$/i.test(file.name) ? "csv" : "json",
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    } });
  });
}
