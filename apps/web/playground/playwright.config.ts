import { defineConfig } from "@playwright/test";

const url = process.env.PLAYGROUND_URL;
export default defineConfig({
  testDir: ".",
  testMatch: ["preview.spec.ts", "standalone.spec.ts"],
  workers: 1,
  expect: { timeout: 15000 },
  timeout: 60000,
  use: {
    baseURL: url || "http://localhost:2710",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: url ? undefined : {
    command: "pnpm playground:dev",
    cwd: "..",
    url: "http://localhost:2710",
    reuseExistingServer: true,
  },
});
