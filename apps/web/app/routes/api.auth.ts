import { getServices } from "../server/context";
import type { Route } from "./+types/api.auth";

// Better Auth owns everything under /api/auth (incl. its own origin checks).
export const loader = ({ request, context }: Route.LoaderArgs) => getServices(context).auth.handler(request);
export const action = ({ request, context }: Route.ActionArgs) => getServices(context).auth.handler(request);
