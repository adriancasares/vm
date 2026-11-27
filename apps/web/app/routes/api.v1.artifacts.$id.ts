import { getArtifact } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.artifacts.$id";

export const loader = ({ request, context, params }: Route.LoaderArgs) =>
  getArtifact(request, getServices(context), params.id);
export const action = () => methodNotAllowed("GET");
