import { getPublicPreview } from "../server/api/artifacts";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.artifacts.$id.preview.$hash";

export const loader = ({ params, context }: Route.LoaderArgs) =>
  getPublicPreview(getServices(context), params.id, params.hash);
