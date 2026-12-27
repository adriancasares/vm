import { commit, flush, pack, packet, packets } from "./git";
import { ApiError, badRequest, forbidden, handle, methodNotAllowed, readBytes } from "./http";
import { releaseFiles } from "./release-files";
import type { Services } from "./services";

const headers = (type: string) => ({
  "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  "Content-Type": "application/x-git-upload-pack-" + type,
});
const branch = "refs/heads/main";
const limit = 1024 * 1024;

// Earlier versions are visible only to their owner, so the current release is
// always a single commit with no history. Don't reveal who published it.
async function head(request: Request, s: Services, segment: string) {
  const { p, version, files } = await releaseFiles(request, s, segment);
  return commit(files, p.title.replace(/\s+/g, " ") + " v" + version,
    "Voter Models <noreply@votermodels.com>", Number(p.updated_at));
}

/** Answer the first request of a clone or fetch, over Git's smart HTTP protocol. */
export function gitRefs(request: Request, s: Services, segment: string) {
  return handle(async () => {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
    if (new URL(request.url).searchParams.get("service") !== "git-upload-pack") {
      throw forbidden("Published notebooks are read-only. Clone with a current version of Git.");
    }
    const { oid } = await head(request, s, segment);
    return new Response(packet("# service=git-upload-pack\n") + flush +
      packet(oid + " HEAD\0multi_ack_detailed shallow symref=HEAD:" + branch + " agent=votermodels\n") +
      packet(oid + " " + branch + "\n") + flush, { headers: headers("advertisement") });
  });
}

async function body(request: Request) {
  const tooLarge = () => new ApiError(413, "too_large", "Request is too large.");
  const gzip = /^(x-)?gzip$/.test(request.headers.get("content-encoding") ?? "");
  // Git compresses longer requests. Bound the size after expanding it.
  const plain = gzip && request.body ? new Request(request.url, { method: "POST", duplex: "half",
    body: request.body.pipeThrough(new DecompressionStream("gzip")) } as RequestInit) : request;
  try { return packets(new TextDecoder().decode(await readBytes(plain, limit, tooLarge))); }
  catch (error) { throw error instanceof ApiError ? error : badRequest("Invalid Git request."); }
}

/** Send the release as a pack. */
export function gitPack(request: Request, s: Services, segment: string) {
  return handle(async () => {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const lines = await body(request);
    const { oid, objects } = await head(request, s, segment);
    const wants = lines.filter(line => line.startsWith("want ")).map(line => line.slice(5, 45));
    if (!wants.length || wants.some(want => want !== oid)) {
      return new Response(packet("ERR This notebook was just updated. Try again.\n"), { headers: headers("result") });
    }
    // The commit has no parents, so any requested depth includes everything.
    // Git may ask about depth, then list commits it already has, before "done".
    // It has no use for any of those here, so the answer is always NAK.
    const done = lines.includes("done");
    const reply = (lines.some(line => line.startsWith("deepen")) ? flush : "") +
      (done || lines.some(line => line.startsWith("have ")) ? packet("NAK\n") : "");
    if (!done) return new Response(reply, { headers: headers("result") });
    const chunks = pack(objects);
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode(reply)); },
      async pull(controller) {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      async cancel() { await chunks.return(undefined); },
    }), { headers: headers("result") });
  });
}
