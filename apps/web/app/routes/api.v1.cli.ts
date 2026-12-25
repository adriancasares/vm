import { cliApi } from "../server/api/cli";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.cli";

export function loader({ request, context, params }: Route.LoaderArgs) {
  return cliApi(request, getServices(context), params.operation);
}

export function action({ request, context, params }: Route.ActionArgs) {
  return cliApi(request, getServices(context), params.operation);
}
