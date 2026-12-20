import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("markets", "routes/markets.tsx"),
  route("api/v1/markets/input", "routes/api.v1.markets.input.ts"),
  route("api/v1/markets", "routes/api.v1.markets.ts"),
  route("datasets", "routes/datasets.tsx"),
  route("edit/:id", "routes/edit.tsx"),
  route("m/:id", "routes/viewer.tsx"),

  route("api/health", "routes/api.health.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
  route("api/dev/sign-in", "routes/api.dev.sign-in.ts"),
  route("api/v1/artifacts", "routes/api.v1.artifacts.ts"),
  route("api/v1/artifacts/:id", "routes/api.v1.artifacts.$id.ts"),
  route("api/v1/artifacts/:id/files", "routes/api.v1.artifacts.$id.files.ts"),
  route("api/v1/artifacts/:id/thumbnail/:image", "routes/api.v1.artifacts.$id.thumbnail.$image.ts"),
  route("api/v1/artifacts/:id/publish", "routes/api.v1.artifacts.$id.publish.ts"),
  route("api/v1/datasets", "routes/api.v1.datasets.ts"),
  route("api/v1/datasets/:id", "routes/api.v1.datasets.$id.ts"),
  route("api/v1/datasets/:id/input", "routes/api.v1.datasets.$id.input.ts"),
  route("api/v1/inputs/:id", "routes/api.v1.inputs.$id.ts"),
  route("api/v1/keys", "routes/api.v1.keys.ts"),
  route("api/v1/model", "routes/api.v1.model.ts"),
  route(".well-known/*", "routes/oauth.discovery.ts"),
  route("oauth/authorize", "routes/oauth.authorize.tsx"),
  route("oauth/token", "routes/oauth.token.ts"),
  route("mcp", "routes/mcp.ts"),
  route("api/v1/chat", "routes/api.v1.chat.ts"),
  route("agents", "routes/agents.tsx"),
  // JSON 404 for anything else under /api instead of the HTML error page.
  route("api/*", "routes/api.not-found.ts"),
] satisfies RouteConfig;
