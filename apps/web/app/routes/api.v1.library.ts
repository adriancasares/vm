import { getServices } from "../server/context";
import { handle } from "../server/http";
import { recordActivity } from "../server/library";
import { requireUser } from "../server/session";
import type { Route } from "./+types/api.v1.library";

export function action({ request, context }: Route.ActionArgs) {
  return handle(async () => {
    const s = getServices(context);
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const form = await request.formData();
    await recordActivity(s, user.id, String(form.get("id")), String(form.get("intent")));
    return Response.json({ ok: true });
  });
}
