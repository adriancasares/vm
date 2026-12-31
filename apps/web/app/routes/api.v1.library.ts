import { getServices } from "../server/context";
import { badRequest, handle } from "../server/http";
import { publishedLibrary, recordActivity } from "../server/library";
import { requireUser } from "../server/session";
import type { Route } from "./+types/api.v1.library";

export function loader({ request, context }: Route.LoaderArgs) {
  return handle(async () => {
    const s = getServices(context);
    const { user } = await requireUser(request, s);
    if (new URL(request.url).searchParams.get("section") !== "published") throw badRequest("Unknown library section");
    return Response.json(await publishedLibrary(s, user.id), {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}

export function action({ request, context }: Route.ActionArgs) {
  return handle(async () => {
    const s = getServices(context);
    const { user } = await requireUser(request, s);
    const form = await request.formData();
    await recordActivity(s, user.id, String(form.get("id")), String(form.get("intent")));
    return Response.json({ ok: true });
  });
}
