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
  route("desktop/sign-in", "routes/desktop-sign-in.tsx"),
  route("library", "routes/home.tsx", { id: "library" }),
  route("library/files", "routes/retired.ts", { id: "retired-library-files" }),
  route(".md", "routes/home-md.ts"),
  route("index.md", "routes/home-md.ts", { id: "index-md" }),
  route("skill.md", "routes/skill-md.ts"),
  route("markets", "routes/markets.tsx"),
  route("api/v1/markets/input", "routes/api.v1.markets.input.ts"),
  route("api/v1/markets", "routes/api.v1.markets.ts"),
  ...publicPage("datasets", "datasets"),
  ...publicPage("docs/component-gallery", "component-gallery"),
  // Markdown pages from the repo-root docs folder; see app/docs/site.ts.
  route("docs", "routes/docs.tsx", { id: "docs-index" }),
  route("docs.md", "routes/docs.tsx", { id: "docs-index-md" }),
  route("docs/*", "routes/docs.tsx", { id: "docs-page" }),
  route("edit/:id", "routes/retired.ts"),
  route("avatars/:state/:color/:face/:hat/:variant", "routes/avatar.tsx"),
  route("notebook/local/:project/:block?", "routes/preview.tsx"),
  route("preview/:project/:block?", "routes/preview.tsx", { id: "legacy-preview" }),
  route("m/:id", "routes/viewer.tsx"),
  route("m/:id/info/refs", "routes/git-refs.ts"),
  route("m/:id/git-upload-pack", "routes/git-upload-pack.ts"),

  route("api/v1/library", "routes/api.v1.library.ts"),
  route("api/v1/cli/:operation", "routes/api.v1.cli.ts"),
  route("api/health", "routes/api.health.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
  route("api/dev/sign-in", "routes/api.dev.sign-in.ts"),
  route("files", "routes/retired.ts", { id: "retired-files" }),
  route("p/:id", "routes/publication.tsx"),
  route("notebook/:id?", "routes/retired.ts", { id: "retired-notebook" }),
  route("notebooks/:id?", "routes/retired.ts", { id: "retired-notebooks" }),
  route("api/v1/publications/:id?/:operation?", "routes/api.v1.publications.ts"),
  route("api/v1/artifacts/:id/thumbnail/:image", "routes/api.v1.artifacts.$id.thumbnail.$image.ts"),
  route("api/v1/artifacts/:id/preview/:hash", "routes/api.v1.artifacts.$id.preview.$hash.ts"),
  route("api/v1/inputs/:id", "routes/api.v1.inputs.$id.ts"),
  // JSON 404 for anything else under /api instead of the HTML error page.
  route("api/*", "routes/api.not-found.ts"),
] satisfies RouteConfig;
