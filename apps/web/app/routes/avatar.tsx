import { renderToStaticMarkup } from "react-dom/server";
import { StateAvatar } from "../publish/StateAvatar";
import { stateIcon } from "../server/api/presentation";
import { handle, notFound } from "../server/http";
import type { Route } from "./+types/avatar";

// Only built-in shapes and validated palette options enter a shared SVG.
// No model, user, or private data is needed to serve these assets.
export function loader({ params }: Route.LoaderArgs) {
  return handle(async () => {
    if (params.variant !== "tab.svg" && params.variant !== "header.svg") throw notFound();
    const favicon = params.variant === "tab.svg";
    const icon = stateIcon(params);
    const svg = renderToStaticMarkup(<StateAvatar icon={icon} size={favicon ? 32 : 38} favicon={favicon} />);
    return new Response(svg, { headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    } });
  });
}
