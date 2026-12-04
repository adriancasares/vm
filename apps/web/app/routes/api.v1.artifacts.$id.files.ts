import { putFiles } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.artifacts.$id.files";

export const loader = () => methodNotAllowed("PUT");
export function action({ request, context, params }: Route.ActionArgs) {
  if (request.method !== "PUT") return methodNotAllowed("PUT");
  return putFiles(request, getServices(context), params.id);
}
