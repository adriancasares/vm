import { runApi } from "../server/api/request-run";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.notebooks.$id.run";

export function action({ request, context, params }: Route.ActionArgs) {
  return runApi(request, getServices(context), params.id);
}
