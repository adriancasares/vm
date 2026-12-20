import { changeDataset, downloadDataset } from "../server/api/datasets";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.datasets.$id";

export function loader({ request, context, params }: Route.LoaderArgs) {
  return downloadDataset(request, getServices(context), params.id);
}

export function action({ request, context, params }: Route.ActionArgs) {
  if (request.method !== "PATCH" && request.method !== "DELETE") return methodNotAllowed("GET, PATCH, DELETE");
  return changeDataset(request, getServices(context), params.id);
}
