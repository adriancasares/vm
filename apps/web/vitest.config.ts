import { publicTables } from "./scripts/public-tables.ts";
// Standalone config so vitest doesn't load vite.config.ts (the Cloudflare and
// React Router plugins boot workerd). Unit/Store tests run in plain Node.
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [publicTables()],
  test: {
    include: ["app/**/*.test.ts", "test/**/*.test.ts"],
  },
});
