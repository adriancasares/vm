import { createArtifact } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.artifacts";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  return createArtifact(request, getServices(context));
}
