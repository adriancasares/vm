import { mcpEndpoint } from "../lib/agent";
import { listingPath, paging } from "../lib/paging";
import { viewerPath } from "../lib/urls";
import { getServices } from "../server/context";
import { markdown, plain } from "../server/markdown";
import type { Route } from "./+types/home-md";

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const { page, size, options } = paging(url.searchParams.get("page"), 20);
  const { store, env } = getServices(context);
  const models = await store.listPublicArtifacts(options);
  const links = models.slice(0, size).map(model => `- [${plain(model.title)}](${viewerPath(model)}.md)`);
  return markdown(request, [
    "# Public models",
    "Use the Models MCP server at `" + mcpEndpoint(new URL(env.BETTER_AUTH_URL).origin) + "`. [Connect Models](/docs/agents)",
    "Append `.md` to a public page path before its query string to read it as Markdown.",
    "[Editing guide](/docs/agents.md) · [Components](/docs/component-gallery.md) · [Datasets](/datasets.md)",
    links.join("\n") || "No public models on this page.",
    ...(models.length > size ? [`[Next page](${listingPath("/", page + 1)})`] : []),
  ].join("\n\n") + "\n");
}
