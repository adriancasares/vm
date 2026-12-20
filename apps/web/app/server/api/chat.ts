import { ApiError, badRequest, handle, methodNotAllowed, notFound, readBytes, readJson } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { chatReplies } from "../store/replies";
import { LIMITS } from "./validate";

const unavailable = () => notFound("Reply code or token expired, closed or already used.");
const tooLarge = () => new ApiError(413, "too_large", "The file exceeds 256 KiB.");

export async function chatApi(request: Request, s: Services) {
  const response = await handle(async () => {
    const replies = chatReplies(s.db);
    const code = request.headers.get("X-Reply-Code");
    if (request.method === "POST" && code !== null) {
      if (!/^[a-zA-Z0-9]{24}$/.test(code)) throw unavailable();
      const exchange = await replies.redeem(code);
      if (!exchange) throw unavailable();
      return Response.json(exchange);
    }
    if (request.method === "PUT") {
      const token = request.headers.get("X-Reply-Token") ?? "";
      if (!/^[a-zA-Z0-9]{32}$/.test(token)) throw unavailable();
      const bytes = await readBytes(request, LIMITS.maxFileBytes, tooLarge);
      const source = new TextDecoder().decode(bytes);
      if (!source.trim()) throw badRequest("Provide the complete proposed file.");
      if (!await replies.submit(token, source)) throw unavailable();
      return Response.json({ sent: true });
    }

    const { user } = await requireUser(request, s, { sessionOnly: true });
    const id = request.headers.get("X-Reply-Id") ?? "";
    switch (request.method) {
      case "POST": {
        const { artifactId, source } = await readJson(request);
        if (typeof artifactId !== "string" || (await s.store.getArtifact(artifactId))?.ownerId !== user.id) {
          throw notFound("Model unavailable.");
        }
        if (typeof source !== "string") throw badRequest("Provide the current source.");
        if (new TextEncoder().encode(source).length > LIMITS.maxFileBytes) throw tooLarge();
        return Response.json(await replies.open(user.id, artifactId, source), { status: 201 });
      }
      case "GET": {
        const reply = await replies.read(user.id, id);
        if (!reply) throw unavailable();
        return Response.json(reply);
      }
      case "DELETE":
        await replies.close(user.id, id);
        return new Response(null, { status: 204 });
      default: return methodNotAllowed("GET, POST, PUT, DELETE");
    }
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
