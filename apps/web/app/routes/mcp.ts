import { mcp } from "../server/api/mcp";
import { getServices } from "../server/context";
import type { Route } from "./+types/mcp";

export const loader = ({ request, context }: Route.LoaderArgs) => mcp(request, getServices(context));
export const action = ({ request, context }: Route.ActionArgs) => mcp(request, getServices(context));
