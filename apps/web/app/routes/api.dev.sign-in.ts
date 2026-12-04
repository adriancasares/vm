import { devSignIn } from "../server/api/dev";
import { getServices } from "../server/context";
import { errorResponse } from "../server/http";
import type { Route } from "./+types/api.dev.sign-in";

export const loader = () => errorResponse(404, "not_found", "Not found");
export const action = ({ request, context }: Route.ActionArgs) => devSignIn(request, getServices(context));
