import { redirect } from "react-router";
import type { Route } from "./+types/datasets";

/** Datasets are a filter on the home page. `/datasets.md` still lists them as Markdown. */
export function loader({ url }: Route.LoaderArgs) {
  if (url.searchParams.get("view") === "mine") return redirect("/library?status=dataset");
  const q = url.searchParams.get("q");
  return redirect("/?type=dataset" + (q ? "&q=" + encodeURIComponent(q) : ""));
}
