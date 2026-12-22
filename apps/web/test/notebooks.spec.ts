import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { execFileSync } from "node:child_process";

test("save a private notebook, edit a source and reopen its graph", async ({ page }) => {
  const response = await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_author" } });
  expect(response.ok()).toBeTruthy();
  await page.goto("/notebooks");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await expect(page.locator(".nd-graph strong")).toHaveText(["features", "clusters", "map"]);
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await page.getByLabel("Source file").selectOption("cluster.py");
  const code = page.getByLabel("cluster.py", { exact: true });
  await code.fill((await code.inputValue()).replace("n_clusters=6", "n_clusters=7"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download source" }).click();
  const archived = unzipSync(readFileSync(await (await download).path()));
  expect(strFromU8(archived["cluster.py"])).toContain("n_clusters=7");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Private · Revision 2")).toBeVisible();
  await page.reload();
  await page.locator(".nd-cell").nth(1).locator(".nd-code summary").click();
  await expect(page.getByLabel("clusters code")).toHaveValue(/n_clusters=7/);
  const id = page.url().split("/").at(-1);
  const path = "/api/v1/notebooks/" + id;
  const current = await (await page.request.get(path)).json();
  expect((await page.request.put(path, { data: { ...current, title: "Edited by another session" } })).ok()).toBeTruthy();
  await page.getByLabel("Notebook title").fill("My draft");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Load revision 3" })).toBeVisible();
  await expect(page.getByLabel("Notebook title")).toHaveValue("My draft");
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Load revision 3" }).click();
  await expect(page.getByLabel("Notebook title")).toHaveValue("Edited by another session");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("personal worker runs county SQL and Python and promotes a standalone map", async ({ page, browser }) => {
  test.skip(!process.env.NOTEBOOK_DOCKER, "Requires the local compute image.");
  await page.request.post("/api/dev/sign-in", { data: { userId: "county_" + Date.now() } });
  await page.goto("/notebooks");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  await page.getByText("Worker setup", { exact: true }).click();
  await page.getByRole("button", { name: "Register worker" }).click();
  const token = await page.getByLabel("Access token").inputValue();
  const id = page.url().split("/").at(-1)!;
  await page.getByText("Worker setup", { exact: true }).click();
  await expect(page.getByLabel("Active worker")).not.toHaveValue("");
  await page.getByRole("button", { name: "Run all" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Queued/ })).toBeVisible();
  execFileSync("python3", ["-B", "workers/local/worker.py", "--once", "--notebook", id],
    { cwd: "../..", env: { ...process.env, MODELS_WORKER_TOKEN: token }, timeout: 30000 });
  await expect(page.locator(".nb-table")).toHaveCount(2);
  await expect(page.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  await page.getByRole("button", { name: "Save private dataset" }).last().click();
  await expect(page.getByText(/Manage dataset/)).toBeVisible();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Save private artifact" }).click();
  const draft = await page.getByRole("link", { name: /Edit artifact/ }).getAttribute("href");
  const artifactId = draft!.split("/").at(-1);
  const release = await page.request.post("/api/v1/artifacts/" + artifactId + "/publish", { data: { visibility: "public" } });
  expect(release.status()).toBe(200);
  const visitor = await browser.newPage();
  await visitor.goto("/m/" + artifactId);
  await expect(visitor.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  const groups = visitor.frameLocator("iframe").getByRole("button", { name: /^Group / });
  await expect(groups).toHaveCount(6);
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-pressed", "true");
  await visitor.close();
  await page.locator(".nd-cell").nth(1).locator(".nd-code summary").click();
  await page.getByLabel("clusters code").fill("raise ValueError('test failure')");
  await expect(page.locator(".nb-status")).toHaveText([/Current/, /Stale/, /Stale/]);
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await expect(page.locator(".nb-status")).toHaveText([/Current/, /Stale/, /Stale/]);
  await page.getByRole("button", { name: "Document", exact: true }).click();
  await page.getByRole("button", { name: "Run clusters" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Queued/ })).toBeVisible();
  execFileSync("python3", ["-B", "workers/local/worker.py", "--once", "--notebook", id],
    { cwd: "../..", env: { ...process.env, MODELS_WORKER_TOKEN: token }, timeout: 30000 });
  await expect(page.getByRole("alert")).toContainText("test failure");
  await expect(page.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
});

test("a saved artifact opens as a separate one-block notebook", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_copy" } });
  const response = await page.request.post("/api/v1/artifacts", { data: {
    title: "Original", files: { "model.tsx": "export default function Model(){return <p>A standalone view</p>}" },
  } });
  const { id } = await response.json();
  await page.goto("/edit/" + id);
  await page.getByRole("button", { name: "Copy to notebook" }).click();
  await page.waitForURL("**/notebooks/*");
  await expect(page.frameLocator("iframe").getByText("A standalone view")).toBeVisible();
  await expect(page.locator(".nd-cell")).toHaveCount(1);
});

test("an unavailable file blocks its consumers before dispatch", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "missing_file" } });
  const entry = "missing.notebook.md";
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '+++\n[inputs]\nrows = "files/12aBc3456789@1"\n+++\n\n' +
      '```sql id="votes" inputs=["rows"]\nSELECT * FROM rows\n```\n\n' +
      '```python id="result" inputs=["votes"]\noutput(inputs["votes"])\n```\n\n' +
      '```sql id="ok"\nSELECT 1\n```',
  } } });
  const { id, revision } = await response.json();
  await page.goto("/notebooks/" + id);
  await expect(page.locator(".nb-status")).toHaveText([/Blocked/, /Blocked/, /Uncomputed/]);
  const run = await page.request.post("/api/v1/notebooks/" + id + "/run", { data: { revision, workerId: "test" } });
  expect(run.status()).toBe(400);
  expect(await run.text()).toContain("Unavailable public file");
});
