import { parseNotebook, serializeNotebook } from "@models/notebook";
import { viewerId, viewerPath } from "../lib/urls";
import { visibleRelease } from "./api/publications";
import { hasTableObject, readTableObject } from "./catalog";
import { handle, methodNotAllowed, notFound } from "./http";
import type { Publication, Snapshot } from "./publications";
import type { Services } from "./services";
import { getCaller } from "./session";
import { tar, type TarFile } from "./tar";

// Titles can hold 200 characters of any script. File systems stop at 255 bytes.
function folderName(p: Publication) {
  const segment = decodeURIComponent(viewerPath(p).slice("/m/".length));
  const slug = [...segment.slice(0, -p.id.length)].slice(0, 60).join("").replace(/-$/, "");
  return slug ? slug + "-" + p.id : p.id;
}

// Frozen inputs only resolve on the host. Point each one at its copy in the
// archive so the CLI can run the notebook as extracted.
export function releaseFolder({ source: { entry, files }, tables }: Pick<Snapshot, "source" | "tables">) {
  const doc = parseNotebook(files[entry]);
  const base = entry.slice(0, entry.lastIndexOf("/") + 1);
  const objects = Object.entries(tables).map(([name, key]) => {
    const input = Object.hasOwn(doc.inputs, name);
    const path = (input ? "data/" : "results/") + name + ".arrow";
    if (input) doc.inputs[name] = "local/" + path;
    return { path: base + path, key };
  });
  return { files: { ...files, [entry]: serializeNotebook(doc) }, objects };
}

/** Serve /m/<title>-<id>.tar.gz with the same access rules as the page. */
export function releaseArchive(request: Request, s: Services, segment: string) {
  return handle(async () => {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
    const query = new URL(request.url).searchParams;
    const viewer = (await getCaller(request, s))?.user.id;
    const { p, snapshot } = await visibleRelease(s, viewerId(segment), viewer,
      query.has("version") ? Number(query.get("version")) : undefined);
    const { files, objects } = releaseFolder(snapshot);
    // Fail with a status now. Once streaming starts we can only cut the download short.
    for (const { key } of objects) if (!await hasTableObject(s, key)) throw notFound();

    const root = folderName(p);
    async function* contents(): AsyncGenerator<TarFile> {
      const encoder = new TextEncoder();
      for (const [path, text] of Object.entries(files)) yield { path: root + "/" + path, bytes: encoder.encode(text) };
      // Hold one table in memory at a time.
      for (const { path, key } of objects) {
        const object = await readTableObject(s, key);
        if (!object) throw Error("Missing release table");
        yield { path: root + "/" + path, bytes: new Uint8Array(await object.arrayBuffer()) };
      }
    }
    const body = request.method === "HEAD" ? null
      : tar(contents(), Number(p.updated_at)).pipeThrough(new CompressionStream("gzip"));
    return new Response(body, { headers: {
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Type": "application/gzip",
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(root + ".tar.gz"),
    } });
  });
}
