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
  return {
    plugins: [cloudflare({
      viteEnvironment: { name: "ssr" },
      config: sameOrigin ? { vars: { USERCONTENT_ORIGIN: "http://localhost:2700/__preview" } } : undefined,
    }), reactRouter()],
    // Must match BETTER_AUTH_URL in wrangler.jsonc (auth callbacks + CSRF origin check),
    // so fail instead of drifting to another port.
    server: {
      port: 2700, strictPort: true,
      proxy: sameOrigin ? {
        "^/__preview/": { ...forward, rewrite: path => path.slice("/__preview".length) },
        "^/data/": forward,
      } : undefined,
    },
    preview: { port: 2700, strictPort: true },
  };
});
