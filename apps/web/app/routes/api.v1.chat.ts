import { chatApi } from "../server/api/chat";
import { getServices } from "../server/context";
import type { Route } from "./+types/api.v1.chat";

export const loader = ({ request, context }: Route.LoaderArgs) => chatApi(request, getServices(context));
export const action = ({ request, context }: Route.ActionArgs) => chatApi(request, getServices(context));
