import { expect, test } from "@playwright/test";
import type { HostToFrame } from "@models/protocol";

test("only serves the isolated shell and public assets", async ({ request, baseURL }) => {
  const response = await request.get("/frame");
  expect(response.ok()).toBe(true);
  const host = (await response.text()).match(/data-parent-origin="([^"]+)"/)?.[1];
  expect(host).toMatch(/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/);
  const policy = response.headers()["content-security-policy"];
  expect(policy.split("; ")).toEqual(expect.arrayContaining([
    "sandbox allow-scripts", "default-src 'none'", "worker-src 'none'",
    "frame-ancestors " + host, "connect-src 'self' " + baseURL + " " + host + "/api/v1/inputs/",
  ]));
  expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  for (const path of ["/", "/editor.js", "/a/example", "/api/v1/inputs/selected"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  expect((await request.get("/frame.js", { headers: { "Service-Worker": "script" } })).status()).toBe(403);
  expect((await request.get("/data.js", { headers: { "Sec-Fetch-Dest": "serviceworker" } })).status()).toBe(403);
});

// Read from the Worker itself. Intercepted requests skip WebKit's policy check.
test("a sandboxed document can load the map data", async ({ page }) => {
  await page.goto("/frame");
  expect(await page.evaluate(async () => {
    const response = await fetch(new URL("/data/manifest.json", document.URL)).catch(String);
    return [self.origin, typeof response === "string" ? response : response.status];
  })).toEqual(["null", 200]);
});

test("a trusted parent mounts a model over a private port and the sandbox reads its inputs", async ({ page, request, baseURL }) => {
  const shell = await request.get("/frame");
  const host = (await shell.text()).match(/data-parent-origin="([^"]+)"/)![1];
  const preview: HostToFrame = {
    v: 1, type: "preview", requestId: 1, mode: "light", values: {},
    draft: { entry: "model.js", files: { "model.js": `
      import { createElement as h } from "react";
      import { Map, Fill } from "@models/map";
      import { publicTable, selectedTable } from "@models/data";
      const a = await publicTable("ABCDEFGHIJKL");
      const b = await selectedTable();
      export default function Model() {
        return h("main", null,
          h("output", null, self.origin + ":" + a.rows[0].id + ":" + b.rows[0].id),
          h(Map, null, h(Fill, { values: { KS: 0.5 } })));
      }` } },
  };

  // Simulate the trusted host and a separate HTTPS sandbox, routing all
  // shell/SDK and geometry requests to the actual local Worker.
  const sandbox = host === "https://sandbox.example" ? "https://frame.example" : "https://sandbox.example";
  const inputs: (string | null)[][] = [];
  await page.route("**/*", async route => {
    const req = route.request();
    // WebKit also routes the module the runtime imports from its own memory.
    if (req.url().startsWith("blob:")) return route.continue();
    const { origin, pathname } = new URL(req.url());
    if (origin === sandbox) {
      const response = await request.get(pathname);
      const headers = response.headers();
      // The Worker names the origin it was reached at. Here that is the sandbox.
      const policy = headers["content-security-policy"];
      if (policy) headers["content-security-policy"] = policy.replaceAll(baseURL!, sandbox);
      return route.fulfill({ response, headers });
    }
    if (origin === host && pathname === "/") return route.fulfill({
      contentType: "text/html",
      body: `<iframe sandbox="allow-scripts" src="${sandbox}/frame#lite&input=test-ticket"></iframe>
        <script>
          const frame = document.querySelector("iframe");
          frame.onload = () => {
            const { port1, port2 } = new MessageChannel();
            port1.onmessage = ({ data }) => {
              if (data.type === "booted") port1.postMessage(${JSON.stringify(preview)});
              if (data.type === "error") document.title = data.message;
            };
            frame.contentWindow.postMessage("connect", "*", [port2]);
          };
        </script>`,
    });
    if (origin === host && pathname.startsWith("/api/v1/inputs/")) {
      inputs.push([req.method(), pathname, req.postData()]);
      const selected = pathname.endsWith("/selected");
      return route.fulfill({
        headers: {
          "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-Table-Format",
          "X-Table-Format": selected ? "json" : "csv",
        },
        body: selected ? '[{"id":"02"}]' : "id\n01",
      });
    }
    return route.abort();
  });
  await page.goto(host);
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("output")).toHaveText("null:01:02");
  await expect(frame.locator('path[data-level="state"]')).toHaveCount(51);
  expect(inputs).toEqual([
    ["GET", "/api/v1/inputs/ABCDEFGHIJKL", null],
    ["POST", "/api/v1/inputs/selected", "test-ticket"],
  ]);
});
