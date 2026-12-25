import { publicTables } from "./scripts/public-tables.ts";
// Standalone config so vitest doesn't load vite.config.ts (the Cloudflare and
// React Router plugins boot workerd). Unit/Store tests run in plain Node.
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [publicTables()],
  test: {
    globalSetup: "./test/postgres-snapshot.ts",
    // Test files share modules within a worker. Restore any globals a test changes.
    isolate: false,
    // Vitest leaves one CPU idle by default, which is half of a hosted runner.
    maxWorkers: process.env.CI ? "100%" : undefined,
    include: ["app/**/*.test.ts", "test/**/*.test.ts"],
  },
});
