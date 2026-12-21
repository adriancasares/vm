import { getServices } from "../server/context";
import { editHeaders } from "../server/api/edit";
import { getCaller } from "../server/session";
import type { Route } from "./+types/edit-draft";

// Poll only the pointer until another writer advances it.
export async function loader({ request, params, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const model = caller && await s.store.getArtifact(params.id);
  if (!caller || !model || model.ownerId !== caller.user.id) {
    return new Response(null, { status: 404, headers: editHeaders });
  }
  const { draftHash, entry, files } = model;
  if (!draftHash || draftHash === url.searchParams.get("since") || files.length !== 1 || files[0] !== entry) {
    return new Response(null, { status: 204, headers: editHeaders });
  }
  const source = (await s.store.getRevisionFiles(params.id, draftHash))[entry];
  return Response.json({ draftHash, source }, { headers: editHeaders });
}
