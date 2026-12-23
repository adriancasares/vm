import { publicationApi } from "../server/api/publications";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.publications";

export function loader({ request, context, params }: Route.LoaderArgs) {
  return publicationApi(request, getServices(context), params.id, params.operation);
}
export function action({ request, context, params }: Route.ActionArgs) {
  return publicationApi(request, getServices(context), params.id, params.operation);
}
