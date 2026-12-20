import { marketQuotes } from "../server/api/quotes";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.markets";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context }: Route.ActionArgs) {
  return request.method === "POST" ? marketQuotes(request, getServices(context)) : methodNotAllowed("POST");
}
