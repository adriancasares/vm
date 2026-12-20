import { exchange } from "../server/api/oauth";
import { getServices } from "../server/context";
import type { Route } from "./+types/oauth.token";

export const action = ({ request, context }: Route.ActionArgs) => exchange(request, getServices(context));
export const loader = ({ request, context }: Route.LoaderArgs) => exchange(request, getServices(context));
