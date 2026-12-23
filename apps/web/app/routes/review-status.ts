import { editHeaders } from "../server/api/edit";
import { reviewTarget } from "../server/api/review";
import { getServices } from "../server/context";
import type { Route } from "./+types/review-status";

export async function loader({ params, context }: Route.LoaderArgs) {
  const review = await reviewTarget(getServices(context), params.id);
  return Response.json({ hash: review?.hash ?? null, version: review?.table?.version }, { headers: editHeaders });
}
