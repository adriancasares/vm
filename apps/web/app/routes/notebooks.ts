import { redirect } from "react-router";
import { notebookPath } from "../lib/urls";
import type { Route } from "./+types/notebooks";

export function loader({ params, url }: Route.LoaderArgs) {
  return redirect((params.id ? notebookPath(params.id) : "/notebook") + url.search);
}
