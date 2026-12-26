import { previewCaptures } from "./scripts/preview-captures.ts";
import { publicTables } from "./scripts/public-tables.ts";
import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type ProxyOptions } from "vite";

const forward: ProxyOptions = {
  target: "http://127.0.0.1:8788",
  // The frame server runs model code's SDK and never needs the login.
  configure: proxy => proxy.on("proxyReq", request => {
    request.removeHeader("cookie");
    request.removeHeader("authorization");
  }),
};

export default defineConfig(({ command }) => {
  // Claude desktop's browser blocks local frames on another host or port.
  const sameOrigin = command === "serve" && process.env.SAME_ORIGIN_PREVIEW === "1";
  const prototype = command === "serve" && process.env.LIBRARY_PROTOTYPE === "1";
  const port = prototype ? 2730 : 2700;
  const host = "http://localhost:" + port;
  return {
    plugins: [publicTables(), previewCaptures(), {
      name: "local-auth-origin",
      configureServer(server) {
        // Forwarded ports are often opened by IP. Auth, the frame parent and
        // session cookies all expect localhost. Only redirect browser pages.
        server.middlewares.use((req, res, next) => {
          if (req.method !== "GET" || req.headers.host !== "127.0.0.1:" + port ||
              !req.headers.accept?.includes("text/html") || !req.url?.startsWith("/")) return next();
          res.writeHead(302, { Location: host + req.url });
          res.end();
        });
      },
    }, cloudflare({
      viteEnvironment: { name: "ssr" },
      config: prototype ? { vars: { BETTER_AUTH_URL: host, USERCONTENT_ORIGIN: "http://127.0.0.1:8793" } }
        : sameOrigin ? { vars: { USERCONTENT_ORIGIN: "http://localhost:2700/__preview" } } : undefined,
    }), reactRouter()],
    // Must match BETTER_AUTH_URL in wrangler.jsonc (auth callbacks + CSRF origin check),
    // so fail instead of drifting to another port.
    server: {
      port, strictPort: true,
      host: sameOrigin ? "127.0.0.1" : undefined,
      proxy: sameOrigin ? {
        "^/__preview/": { ...forward, rewrite: path => path.slice("/__preview".length) },
        "^/data/": forward,
      } : undefined,
    },
    preview: { port: 2700, strictPort: true },
  };
});
