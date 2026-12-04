import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare({ viteEnvironment: { name: "ssr" } }), reactRouter()],
  // Must match BETTER_AUTH_URL in wrangler.jsonc (auth callbacks + CSRF origin check),
  // so fail instead of drifting to another port.
  server: { port: 2700, strictPort: true },
  preview: { port: 2700, strictPort: true },
});
