// Author text must not introduce Markdown headings, links or HTML.
export const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]()<>#!|~]/g, "\\$&");

export function markdown(request: Request, body: string, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(request.method === "HEAD" ? null : body, {
    status: init.status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      ...init.headers,
    },
  });
}
