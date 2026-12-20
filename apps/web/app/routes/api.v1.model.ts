import { modelApi } from "../server/api/model";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.model";

export const loader = ({ request, context }: Route.LoaderArgs) => modelApi(request, getServices(context));
export const action = ({ request, context }: Route.ActionArgs) => modelApi(request, getServices(context));
