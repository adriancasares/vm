import { redirect } from "react-router";
import { viewerPath } from "../lib/urls";
import type { Route } from "./+types/retired";

/** Old links to the browser editors and file uploads. An artifact link opens the page readers see. */
export function loader({ params, url }: Route.LoaderArgs) {
  return redirect(params.id && url.pathname.startsWith("/edit/") ? viewerPath(params.id) : "/library");
}
