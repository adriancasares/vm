import { editApi } from "../server/api/edit";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.models.$id.edit";

export const action = ({ request, context, params }: Route.ActionArgs) => editApi(request, getServices(context), params.id);
export const loader = ({ request, context, params }: Route.LoaderArgs) => editApi(request, getServices(context), params.id);
