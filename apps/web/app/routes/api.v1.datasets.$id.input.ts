import { issueInput } from "../server/api/datasets";
import { getServices, localFrameUrl } from "../server/context";
import { errorResponse, methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.datasets.$id.input";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context, params }: Route.ActionArgs) {
  const s = getServices(context);
  if (!localFrameUrl(s)) return errorResponse(404, "not_found", "Not found");
  return request.method === "POST" ? issueInput(request, s, params.id) : methodNotAllowed("POST");
}
