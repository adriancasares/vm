import { readTableObject } from "../catalog";
import { ApiError, handle, notFound, readBytes } from "../http";
import type { Services } from "../services";

const tooLarge = () => new ApiError(413, "too_large", "Expected an input ticket.");

// The opaque sandbox fetches bytes directly. Never consult ambient credentials
// here, even on a request from a signed-in owner. Files made public before uploads
// were removed stay readable, because published models load them by ID.
export function readInput(request: Request, s: Services, id: string) {
  return handle(async () => {
    const store = s.store.datasets;
    const file = request.method === "POST" && id === "selected"
      ? await store.consumeInput(new TextDecoder().decode(await readBytes(request, 32, tooLarge)))
      : await store.publicFile(id);
    if (!file) throw notFound();
    const output = "outputKey" in file;
    const object = await readTableObject(s, output ? file.outputKey : "datasets/" + file.id);
    if (!object) throw notFound();
    return new Response(await object.arrayBuffer(), { headers: {
      "Cache-Control": "private, no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "X-Table-Format",
      "X-Table-Format": output ? "arrow" : /\.csv$/i.test(file.name) ? "csv" : "json",
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    } });
  });
}
