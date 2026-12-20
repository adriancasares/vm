import { requireUser } from "../server/session";
import { uploadDataset } from "../server/api/datasets";
import { getServices } from "../server/context";
import { handle, methodNotAllowed } from "../server/http";
import type { Route } from "./+types/api.v1.datasets";

export function loader({ request, context, url }: Route.LoaderArgs) {
  return handle(async () => {
    const s = getServices(context);
    const { user } = await requireUser(request, s);
    const page = Number(url.searchParams.get("page"));
    const offset = page > 0 && Number.isSafeInteger(page) && Number.isSafeInteger(page * 20) ? (page - 1) * 20 : 0;
    const files = await s.store.datasets.list(user.id, offset);
    return Response.json({ items: files.slice(0, 20), more: files.length > 20 }, { headers: { "Cache-Control": "no-store" } });
  });
}
export function action({ request, context }: Route.ActionArgs) {
  return request.method === "POST" ? uploadDataset(request, getServices(context)) : methodNotAllowed("GET, POST");
}
