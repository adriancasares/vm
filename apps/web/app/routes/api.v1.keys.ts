import { createApiKey } from "../server/api/keys";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.keys";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  return createApiKey(request, getServices(context));
}
