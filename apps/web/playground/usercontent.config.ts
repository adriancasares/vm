import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:8798";
export default defineConfig({
  testMatch: "usercontent.spec.ts",
  use: { baseURL },
  webServer: {
    command: "pnpm exec wrangler dev --config ../../workers/usercontent/wrangler.jsonc --local --ip 127.0.0.1 --port 8798",
    cwd: "..",
    url: baseURL + "/frame",
  },
});
