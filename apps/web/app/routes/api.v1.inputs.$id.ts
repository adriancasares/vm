import { readInput } from "../server/api/datasets";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { errorResponse, methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.inputs.$id";

export function loader({ request, context, params }: Route.LoaderArgs) {
  const s = getServices(context);
  if (!sandboxFrameUrl(s)) return errorResponse(404, "not_found", "Not found");
  return readInput(request, s, params.id);
}

export function action(args: Route.ActionArgs) {
  if (args.request.method !== "POST" || args.params.id !== "selected") return methodNotAllowed("GET");
  return loader(args);
}
