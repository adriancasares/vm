import { type RouteConfig, index, route } from "@react-router/dev/routes";

// Public pages pair an HTML route with a compact, public-only resource loader.
// Dynamic model URLs handle the suffix in viewer middleware.
function publicPage(path: string, name: string) {
  return [
    route(path, `routes/${name}.tsx`),
    route(path + ".md", `routes/${name}-md.ts`),
  ];
}

export default [
  index("routes/home.tsx"),
  route("library", "routes/home.tsx", { id: "library" }),
  route("library/files", "routes/datasets.tsx", { id: "library-files" }),
  route(".md", "routes/home-md.ts"),
  route("index.md", "routes/home-md.ts", { id: "index-md" }),
  route("markets", "routes/markets.tsx"),
  route("api/v1/markets/input", "routes/api.v1.markets.input.ts"),
  route("api/v1/markets", "routes/api.v1.markets.ts"),
  ...publicPage("datasets", "datasets"),
  ...publicPage("docs/agents", "docs-agents"),
  ...publicPage("docs/component-gallery", "component-gallery"),
  // Markdown pages from the repo-root docs folder; see app/docs/site.ts.
  route("docs", "routes/docs.tsx", { id: "docs-index" }),
  route("docs.md", "routes/docs.tsx", { id: "docs-index-md" }),
  route("docs/*", "routes/docs.tsx", { id: "docs-page" }),
  route("review/:id", "routes/review.tsx"),
  route("review/:id/status", "routes/review-status.ts"),
  route("edit/:id/draft", "routes/edit-draft.ts"),
  route("edit/:id", "routes/edit.tsx"),
  route("avatars/:state/:color/:face/:hat/:variant", "routes/avatar.tsx"),
  route("preview/:project/:block?", "routes/preview.tsx"),
  route("m/:id", "routes/viewer.tsx"),

  route("api/v1/library", "routes/api.v1.library.ts"),
  route("api/v1/cli/:operation", "routes/api.v1.cli.ts"),
  route("api/health", "routes/api.health.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
  route("api/dev/sign-in", "routes/api.dev.sign-in.ts"),
  route("files", "routes/datasets.tsx", { id: "files" }),
  route("p/:id", "routes/publication.tsx"),
  route("notebook/:id?", "routes/notebook.tsx"),
  route("notebooks/:id?", "routes/notebooks.ts"),
  route("api/v1/publications/:id?/:operation?", "routes/api.v1.publications.ts"),
  route("api/v1/notebooks/:id/access", "routes/api.v1.notebooks.$id.access.ts"),
  route("api/v1/workers", "routes/api.v1.workers.ts"),
  route("api/v1/runs", "routes/api.v1.runs.ts"),
  route("api/v1/notebooks/:id/run", "routes/api.v1.notebooks.$id.run.ts"),
  route("api/v1/notebooks/:id?", "routes/api.v1.notebooks.ts"),
  route("api/v1/artifacts", "routes/api.v1.artifacts.ts"),
  route("api/v1/artifacts/:id", "routes/api.v1.artifacts.$id.ts"),
  route("api/v1/artifacts/:id/files", "routes/api.v1.artifacts.$id.files.ts"),
  route("api/v1/artifacts/:id/thumbnail/:image", "routes/api.v1.artifacts.$id.thumbnail.$image.ts"),
  route("api/v1/artifacts/:id/preview/:hash", "routes/api.v1.artifacts.$id.preview.$hash.ts"),
  route("api/v1/artifacts/:id/publish", "routes/api.v1.artifacts.$id.publish.ts"),
  route("api/v1/datasets", "routes/api.v1.datasets.ts"),
  route("api/v1/datasets/:id", "routes/api.v1.datasets.$id.ts"),
  route("api/v1/datasets/:id/input", "routes/api.v1.datasets.$id.input.ts"),
  route("api/v1/inputs/:id", "routes/api.v1.inputs.$id.ts"),
  route("api/v1/keys", "routes/api.v1.keys.ts"),
  route("api/v1/models/:id/edit", "routes/api.v1.models.$id.edit.ts"),
  route("api/v1/model/validate", "routes/api.v1.model.validate.ts"),
  route("api/v1/model", "routes/api.v1.model.ts"),
  route(".well-known/*", "routes/oauth.discovery.ts"),
  route("oauth/authorize", "routes/oauth.authorize.tsx"),
  route("oauth/token", "routes/oauth.token.ts"),
  route("mcp", "routes/mcp.ts"),
  route("api/v1/chat", "routes/api.v1.chat.ts"),
  route("reply", "routes/reply.tsx"),
  route("agents", "routes/agents.tsx"),
  // JSON 404 for anything else under /api instead of the HTML error page.
  route("api/*", "routes/api.not-found.ts"),
] satisfies RouteConfig;
