import { getThumbnail } from "../server/api/artifacts";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.artifacts.$id.thumbnail.$image";

export function loader({ request, context, params }: Route.LoaderArgs) {
  return getThumbnail(request, getServices(context), params.id, params.image);
}
