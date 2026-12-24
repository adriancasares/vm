import { redirect } from "react-router";
import { viewerPath } from "../lib/urls";
import { visibleRelease } from "../server/api/publications";
import { getServices } from "../server/context";
import { ApiError } from "../server/http";
import { getCaller } from "../server/session";
import type { Route } from "./+types/publication";

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  try {
    const { p } = await visibleRelease(s, params.id, caller?.user.id);
    const query = new URLSearchParams(url.search);
    if (p.kind === "artifact") query.set("view", "notebook");
    return redirect(viewerPath(p) + (query.size ? "?" + query : ""));
  } catch (e) {
    if (e instanceof ApiError) throw new Response(e.message, { status: e.status });
    throw e;
  }
}
