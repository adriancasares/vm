import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:2721";
export default defineConfig({
  testDir: "./test",
  use: { baseURL, viewport: { width: 1240, height: 960 } },
  webServer: {
    command: "pnpm build && pnpm exec vite preview --port 2721 --strictPort",
    url: baseURL,
  },
});
