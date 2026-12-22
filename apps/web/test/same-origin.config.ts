import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:2700";
export default defineConfig({
  testMatch: "same-origin.spec.ts",
  workers: 1,
  timeout: 30000,
  expect: { timeout: 15000 },
  use: { baseURL, launchOptions: { args: ["--enable-unsafe-swiftshader"] } },
  webServer: {
    command: "pnpm db:migrate:local && pnpm dev:same-origin",
    cwd: "..",
    url: baseURL,
    // A plain dev server would test the wrong frame.
    reuseExistingServer: false,
    timeout: 120000,
  },
});
