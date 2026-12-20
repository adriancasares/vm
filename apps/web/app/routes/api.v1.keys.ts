import { createApiKey, listKeys, revokeKey } from "../server/api/keys";
import { getServices } from "../server/context";
import { handle, methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.keys";

export function loader({ request, context }: Route.LoaderArgs) {
  return handle(async () => Response.json(await listKeys(request, getServices(context)), {
    headers: { "Cache-Control": "private, no-store" },
  }));
}
export function action({ request, context }: Route.ActionArgs) {
  if (request.method === "DELETE") return revokeKey(request, getServices(context));
  if (request.method !== "POST") return methodNotAllowed("GET, POST, DELETE");
  return createApiKey(request, getServices(context));
}
