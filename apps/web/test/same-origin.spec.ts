import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, starter: string, source?: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Local user ID").fill("same_origin");
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await page.getByRole("button", { name: "New artifact" }).click();
  await page.getByLabel("Start from").selectOption(starter);
  await page.getByLabel("Title").fill("Same origin");
  if (source) await page.locator('textarea[name="source"]').fill(source);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/edit/*");
}

test("a map and its data load without leaving the host origin", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", request => {
    if (request.url().startsWith("http")) origins.add(new URL(request.url()).origin);
  });
  await open(page, "swing");
  await expect(page.frameLocator("iframe").locator("canvas")).toBeVisible();
  await expect(page.locator("iframe")).toHaveAttribute("src", baseURL + "/__preview/frame");
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  expect([...origins]).toEqual([baseURL]);
});

test("model code cannot reach the host page, cookies, API or source files", async ({ page }) => {
  await open(page, "custom", `
// The compiler rejects dynamic imports, so load the script through the DOM.
const script = (path: string) => new Promise((resolve, reject) => {
  document.head.append(Object.assign(document.createElement("script"),
    { type: "module", crossOrigin: "anonymous", src: path, onload: resolve, onerror: reject }));
});
const attempt = async (name: string, run: () => unknown) => {
  try { await run(); return name + ":allowed"; } catch { return name + ":blocked"; }
};
const results = await Promise.all([
  attempt("parent", () => parent.document.body),
  attempt("cookie", () => document.cookie),
  attempt("storage", () => localStorage.length),
  attempt("api", () => fetch("/api/v1/artifacts", { mode: "no-cors", credentials: "include" })),
  attempt("page", () => fetch("/", { mode: "no-cors" })),
  attempt("source", () => script("/app/root.tsx")),
  attempt("sdk", () => script("/__preview/react.js")),
  attempt("data", () => fetch("/data/manifest.json").then(r => { if (!r.ok) throw Error(); })),
]);
export default function Model() { return <h1>{results.join(" ")}</h1>; }`);
  await expect(page.frameLocator("iframe").getByRole("heading")).toHaveText(
    "parent:blocked cookie:blocked storage:blocked api:blocked page:blocked source:blocked sdk:allowed data:allowed");
});

test("the frame stays sandboxed when opened directly", async ({ page }) => {
  const response = await page.goto("/__preview/frame");
  const policy = response!.headers()["content-security-policy"];
  expect(policy).toContain("sandbox allow-scripts;");
  expect(policy).not.toContain("'self'");
  expect(await page.evaluate(() => origin)).toBe("null");
});

test("a forwarded IPv4 browser address reaches the configured local sign-in origin", async ({ page }) => {
  await page.goto("http://127.0.0.1:2700/notebook?import&forwarded=1");
  await expect(page).toHaveURL("http://localhost:2700/notebook?import&forwarded=1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Local user ID").fill("forwarded");
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await expect(page.getByRole("button", { name: "forwarded", exact: true })).toBeVisible();
});
