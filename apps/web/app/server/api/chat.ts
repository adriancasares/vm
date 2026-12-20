import { ApiError, badRequest, handle, methodNotAllowed, notFound, readBytes, readJson } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { chatReplies } from "../store/replies";
import { LIMITS } from "./validate";

const headers = { "Cache-Control": "private, no-store" };
const unavailable = () => notFound("Reply code expired, closed or already used.");

export function chatApi(request: Request, s: Services) {
  return handle(async () => {
    const replies = chatReplies(s.db);
    const code = request.headers.get("X-Reply-Code") ?? "";
    // The only operation available to the chat. Never return source, create
    // a revision or run code here. Even a valid session does not change this.
    if (request.method === "PUT") {
      if (!/^[a-zA-Z0-9]{24}$/.test(code)) throw unavailable();
      const bytes = await readBytes(request, LIMITS.maxFileBytes,
        () => new ApiError(413, "too_large", "The proposed file exceeds 256 KiB."));
      const source = new TextDecoder().decode(bytes);
      if (!source.trim()) throw badRequest("Provide the complete proposed file.");
      if (!await replies.submit(code, source)) throw unavailable();
      return Response.json({ sent: true }, { headers });
    }

    const { user } = await requireUser(request, s, { sessionOnly: true });
    switch (request.method) {
      case "POST": {
        const { artifactId } = await readJson(request);
        if (typeof artifactId !== "string" || (await s.store.getArtifact(artifactId))?.ownerId !== user.id) {
          throw notFound("Model unavailable.");
        }
        return Response.json(await replies.open(user.id, artifactId), { status: 201, headers });
      }
      case "GET": {
        const reply = await replies.read(user.id, code);
        if (!reply) throw unavailable();
        return Response.json(reply, { headers });
      }
      case "DELETE":
        await replies.close(user.id, code);
        return new Response(null, { status: 204, headers });
      default: return methodNotAllowed("GET, POST, PUT, DELETE");
    }
  });
}
