import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:2700";
export default defineConfig({
  testMatch: ["local.spec.ts", "agents.spec.ts", "notebooks.spec.ts", "notebook-code.spec.ts", "cli-preview.spec.ts"],
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: { baseURL, launchOptions: { args: ["--enable-unsafe-swiftshader"] } },
  webServer: {
    command: "pnpm db:migrate:local && pnpm dev",
    cwd: "..",
    url: baseURL,
    reuseExistingServer: true,
  },
});
