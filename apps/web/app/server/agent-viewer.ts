import { editingLinks } from "../lib/agent";
import { viewerId, viewerPath } from "../lib/urls";
import { markdown, plain } from "./markdown";
import type { Services } from "./services";

// Only an explicit Markdown range opts in. A browser's */* must still get HTML.
// Specific ranges take precedence over wildcards, even when q=0.
export function wantsMarkdown(accept: string | null) {
  if (!accept) return false;
  const weights = new Map<string, number>();
  for (const range of accept.toLowerCase().split(",")) {
    const [type, ...params] = range.split(";").map(part => part.trim());
    const q = params.find(part => /^q\s*=/.test(part))?.split("=")[1];
    const weight = q === undefined ? 1 : Number(q);
    weights.set(type, weight >= 0 && weight <= 1 ? weight : 0);
  }
  const markdown = weights.get("text/markdown") ?? 0;
  const html = weights.get("text/html") ?? weights.get("text/*") ?? weights.get("*/*") ?? 0;
  return markdown > 0 && (markdown > html || (markdown === html && !weights.has("text/html")));
}

export const viewerHeaders = { "Cache-Control": "private, no-store", Vary: "Accept" };

// Also advertise the endpoint on HEAD and to clients that only inspect response headers.
export function discoveryHeaders(links: ReturnType<typeof editingLinks>) {
  return {
    ...viewerHeaders,
    Link: `<${links.mcp}>; rel="related"; title="Models MCP server (Streamable HTTP)", <${links.guide}>; rel="help"`,
  };
}

export async function markdownViewer(request: Request, s: Services, segment: string) {
  const url = new URL(request.url);
  // This represents a public release only. No session, source, R2 or sandbox lookup.
  const model = await s.store.getArtifact(viewerId(segment));
  if (!model?.publishedHash || model.visibility !== "public") {
    return markdown(request, "Public model unavailable.\n", { status: 404, headers: viewerHeaders });
  }
  const links = editingLinks(new URL(s.env.BETTER_AUTH_URL).origin, model.id);
  const headers = discoveryHeaders(links);
  const path = viewerPath(model) + (segment.endsWith(".md") ? ".md" : "");
  if (url.pathname !== path) {
    return new Response(null, { status: 301, headers: { ...headers, Location: path + url.search } });
  }
  const description = model.presentation?.description;
  const text = [
    "# " + plain(model.title),
    ...(description ? ["> " + plain(description)] : []),
    "## Edit this model",
    "Connect to the Models MCP server at `" + links.mcp + "` using Streamable HTTP.",
    'Call `start_edit` with `' + JSON.stringify({ modelId: model.id }) + '`. Pass `sessionId` to `read_model`, `validate_model` and `save_model`.',
    "If you can only fetch pages or lack `start_edit`, ask the user to [connect Models with write access](" + links.guide + ") and retry. Never ask for a token in chat.",
    "Owner edit access updates the draft. Otherwise you get a one-hour fork. Share only `previewUrl`.",
    "For direct HTTP access, send an empty `POST " + links.edit + "`. Keep `editToken` private. [Editing guide](" + links.markdown + ")",
  ].join("\n\n") + "\n";
  return markdown(request, text, { headers });
}
