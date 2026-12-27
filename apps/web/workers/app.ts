import { createRequestHandler, RouterContextProvider } from "react-router";
import { cloudflareContext } from "../app/server/context";
import { canonicalRedirect } from "./canonical";

export { RunEvents } from "./run-events";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  fetch(request, env, ctx) {
    const moved = canonicalRedirect(request, env.BETTER_AUTH_URL);
    if (moved) return moved;
    // RR8: load context is always a RouterContextProvider. Only the raw
    // Cloudflare bindings go in here; root middleware derives db/store/auth.
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { env, ctx });
    return requestHandler(request, context);
  },
} satisfies ExportedHandler<Env>;
