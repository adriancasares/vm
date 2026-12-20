import { discovery } from "../server/api/oauth";
import { getServices } from "../server/context";
import type { Route } from "./+types/oauth.discovery";

export function loader({ context, params }: Route.LoaderArgs) {
  const path = params["*"];
  if (path !== "oauth-authorization-server" && path !== "oauth-protected-resource/mcp" &&
      path !== "oauth-protected-resource") return new Response(null, { status: 404 });
  return discovery(getServices(context).env, path === "oauth-authorization-server");
}
