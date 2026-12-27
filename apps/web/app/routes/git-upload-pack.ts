import { getServices } from "../server/context";
import { gitPack } from "../server/release-git";
import type { Route } from "./+types/git-upload-pack";

// Both methods, so that a GET gets a 405 and not a missing loader error.
export const loader = ({ request, context, params }: Route.LoaderArgs) =>
  gitPack(request, getServices(context), params.id);
export const action = ({ request, context, params }: Route.ActionArgs) =>
  gitPack(request, getServices(context), params.id);
