import { modelQuote } from "../server/api/quotes";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.markets.input";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context }: Route.ActionArgs) {
  return request.method === "POST" ? modelQuote(request, getServices(context)) : methodNotAllowed("POST");
}
