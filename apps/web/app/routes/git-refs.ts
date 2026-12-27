import { getServices } from "../server/context";
import { gitRefs } from "../server/release-git";
import type { Route } from "./+types/git-refs";

export const loader = ({ request, context, params }: Route.LoaderArgs) =>
  gitRefs(request, getServices(context), params.id);
