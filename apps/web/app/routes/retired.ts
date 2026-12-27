import { redirect } from "react-router";
import { viewerPath } from "../lib/urls";
import type { Route } from "./+types/retired";

/** Old links to the browser editor open the page readers see. */
export const loader = ({ params }: Route.LoaderArgs) => redirect(viewerPath(params.id));
