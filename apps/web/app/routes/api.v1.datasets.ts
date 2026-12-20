import { uploadDataset } from "../server/api/datasets";
import { getServices } from "../server/context";
import { methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.datasets";

export const loader = () => methodNotAllowed("POST");
export function action({ request, context }: Route.ActionArgs) {
  return request.method === "POST" ? uploadDataset(request, getServices(context)) : methodNotAllowed("POST");
}
