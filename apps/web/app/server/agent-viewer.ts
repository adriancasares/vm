import { editingLinks } from "../lib/agent";
import { viewerId, viewerPath } from "../lib/urls";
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

// Author text must not introduce Markdown headings, links or HTML.
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]()<>#!|~]/g, "\\$&");

export const viewerHeaders = { "Cache-Control": "private, no-store", Vary: "Accept" };

export async function markdownViewer(request: Request, s: Services, segment: string) {
  const url = new URL(request.url);
  const headers = new Headers({
    ...viewerHeaders, "Content-Type": "text/markdown; charset=utf-8",
    "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex",
  });
  // This represents a public release only. No session, source, R2 or sandbox lookup.
  const model = await s.store.getArtifact(viewerId(segment));
  if (!model?.publishedHash || model.visibility !== "public") {
    return new Response("Public model unavailable.\n", { status: 404, headers });
  }
  const path = viewerPath(model);
  if (url.pathname !== path) {
    headers.set("Location", path + url.search);
    return new Response(null, { status: 301, headers });
  }
  const { edit, guide } = editingLinks(new URL(s.env.BETTER_AUTH_URL).origin, model.id);
  const description = model.presentation?.description;
  const text = [
    "# " + plain(model.title),
    ...(description ? ["> " + plain(description)] : []),
    "## Edit this model",
    "Send an empty `POST " + edit + "` or call MCP `start_edit` with modelId `" + model.id + "`.",
    "Owner edit access updates the draft. Otherwise you get a one-hour fork. Keep editToken private. Share only previewUrl.",
    "[Editing guide](" + guide + ")",
  ].join("\n\n") + "\n";
  return new Response(request.method === "HEAD" ? null : text, { headers });
}
