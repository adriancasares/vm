import { publishArtifact } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.artifacts.$id.publish";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context, params }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  return publishArtifact(request, getServices(context), params.id);
}
