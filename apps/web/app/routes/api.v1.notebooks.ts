import { notebookApi } from "../server/api/notebooks";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.notebooks";

export function loader({ request, context, params }: Route.LoaderArgs) {
  return notebookApi(request, getServices(context), params.id);
}
export function action({ request, context, params }: Route.ActionArgs) {
  return notebookApi(request, getServices(context), params.id);
}
