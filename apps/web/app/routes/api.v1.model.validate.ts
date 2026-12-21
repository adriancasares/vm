import { modelApi } from "../server/api/model";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.model.validate";

export const action = ({ request, context }: Route.ActionArgs) => modelApi(request, getServices(context), true);
