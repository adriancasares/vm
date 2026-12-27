import { viewerPath } from "../lib/urls";
import { handle, methodNotAllowed } from "./http";
import type { Publication } from "./publications";
import { releaseFiles } from "./release-files";
import type { Services } from "./services";
import { tar, type TarFile } from "./tar";

// Titles can hold 200 characters of any script. File systems stop at 255 bytes.
function folderName(p: Publication) {
  const segment = decodeURIComponent(viewerPath(p).slice("/m/".length));
  const slug = [...segment.slice(0, -p.id.length)].slice(0, 60).join("").replace(/-$/, "");
  return slug ? slug + "-" + p.id : p.id;
}

/** Serve /m/<title>-<id>.tar.gz. */
export function releaseArchive(request: Request, s: Services, segment: string) {
  return handle(async () => {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
    const query = new URL(request.url).searchParams;
    const { p, files } = await releaseFiles(request, s, segment,
      query.has("version") ? Number(query.get("version")) : undefined);
    const root = folderName(p);
    async function* contents(): AsyncGenerator<TarFile> {
      for (const { path, read } of files) yield { path: root + "/" + path, bytes: await read() };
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
