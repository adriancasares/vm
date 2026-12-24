// Protocol clients pin an origin, so a redirect would hide the mismatch.
const PROTOCOL = /^\/(?:api|mcp|oauth|\.well-known)(?:\/|$)/;

/** Send page visits on an old or alternate production host to the canonical one. */
export function canonicalRedirect(request: Request, canonical: string) {
  const host = new URL(canonical);
  const url = new URL(request.url);
  if (host.protocol !== "https:" || url.host === host.host) return;
  if (request.method !== "GET" && request.method !== "HEAD") return;
  if (request.headers.has("Upgrade") || PROTOCOL.test(url.pathname)) return;
  return new Response(null, {
    // Temporary while the domain is new. Browsers cache permanent redirects.
    status: 302,
    headers: { Location: host.origin + url.pathname + url.search, "Cache-Control": "no-store" },
  });
}
