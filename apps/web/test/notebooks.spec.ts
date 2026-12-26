import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { execFileSync } from "node:child_process";
import { viewerId } from "../app/lib/urls";
import type { Run } from "@models/protocol";
import { arrow } from "../../../packages/data/test/fixture";

async function openOptions(page: Page) {
  await page.getByRole("button", { name: "Notebook options" }).click();
}

// Narrow layouts hide the status, so check that it exists.
async function autosaved(page: Page) {
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(1);
}

async function blockOptions(page: Page, name: string) {
  await page.getByRole("button", { name: "Details for " + name, exact: true }).click();
  const menu = page.getByRole("dialog", { name: name + " options" });
  await expect(menu).toBeInViewport();
  return menu;
}

async function openFile(page: Page, file: string) {
  await page.getByRole("button", { name: "Notebook files" }).click();
  await page.getByRole("button", { name: file, exact: true }).click();
}

test("old notebook links preserve the importer and focused block", async ({ page }) => {
  await page.goto("/notebooks?import");
  await expect(page).toHaveURL(url => url.pathname === "/notebook" && url.searchParams.has("import"));
  await page.goto("/notebooks/abc123xyzABC?focus=map");
  await expect(page).toHaveURL("/notebook/abc123xyzABC?focus=map");
});

test("save a private notebook, edit a source and reopen its graph", async ({ page }) => {
  const response = await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_author" } });
  expect(response.ok()).toBeTruthy();
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  await expect(page.getByLabel("Notebook title")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run all" })).toHaveCount(0);
  await page.getByRole("button", { name: "Connect compute" }).click();
  await expect(page.getByRole("button", { name: "Register worker" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".nd-binding .nd-eyebrow .nd-identity")).toHaveText(["votes16", "votes20", "votes24"]);
  const votes = page.getByRole("region", { name: "Input votes16" });
  const heading = votes.locator(".nd-eyebrow");
  const summary = votes.locator(".nd-input-summary");
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await expect(summary).toHaveText("Published dataset · 2016 US presidential election by county · Pinned v1");
  await expect(summary.locator("svg")).toHaveCount(1);
  await expect(votes.getByRole("combobox")).toHaveCount(0);
  await votes.hover();
  await expect(votes.locator(".nd-rail")).toHaveCSS("opacity", "1");
  const before = await summary.boundingBox();
  await votes.getByRole("button", { name: "Change" }).click();
  await expect(heading).toHaveAttribute("aria-expanded", "true");
  await expect(votes.getByRole("combobox", { name: "Input type" })).toContainText("Published dataset");
  const dataset = votes.getByLabel("Search published datasets");
  await dataset.fill("2020 US presidential");
  await page.getByRole("option", { name: /2020 US presidential election by county/ }).click();
  await expect(dataset).toHaveValue("2020 US presidential election by county");
  await votes.getByLabel("Input name").fill("alternate");
  await expect(heading.locator(".nd-identity")).toHaveText("votes16");
  await expect(summary).toHaveText("Published dataset · 2016 US presidential election by county · Pinned v1");
  expect(await summary.boundingBox()).toEqual(before);
  await heading.click();
  await expect(dataset).toBeHidden();
  await heading.click();
  await expect(dataset).toHaveValue("2020 US presidential election by county");
  await votes.getByRole("button", { name: "Cancel" }).click();
  await expect(dataset).toBeHidden();
  await heading.click();
  await expect(dataset).toHaveValue("2016 US presidential election by county");
  await expect(votes.getByLabel("Input name")).toHaveValue("votes16");
  await expect(votes.getByRole("combobox", { name: "Version policy" })).toContainText("Pinned · v1");
  await votes.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Worker setup", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Notebook options" }).click();
  await expect(page.getByText("Worker setup", { exact: true })).toBeVisible();
  await expect(page.getByText("Agent access", { exact: true })).toBeVisible();
  await expect(page.getByText(/Datasets · 3|Attach a dataset/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(page.locator(".nd-graph strong")).toHaveText(["features", "clusters", "map"]);
  await openFile(page, "cluster.py");
  const code = page.getByRole("textbox", { name: "cluster.py", exact: true });
  await expect(code).toContainText("n_clusters=6");
  const lines = await code.locator(".cm-line").allTextContents();
  await code.fill(lines.join("\n").replace("n_clusters=6", "n_clusters=7"));
  await page.getByRole("button", { name: "Notebook files" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download source" }).click();
  const archived = unzipSync(readFileSync(await (await download).path()));
  expect(strFromU8(archived["cluster.py"])).toContain("n_clusters=7");
  await autosaved(page);
  await page.reload();
  await expect(page.getByLabel("clusters code")).toContainText(/n_clusters=7/);
  const id = page.url().split("/").at(-1);
  const path = "/api/v1/notebooks/" + id;
  const current = await (await page.request.get(path)).json();
  expect((await page.request.put(path, { data: { ...current, title: "Edited by another session" } })).ok()).toBeTruthy();
  await page.getByLabel("Notebook title").fill("My draft");
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible({ timeout: 5000 });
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
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const play = page.getByRole("button", { name: "Run features" });
  await expect(page.locator(".nd-rail .nd-play svg")).toHaveCount(3);
  await expect(page.locator(".nd-rail .nd-play")).toHaveText(["Run", "Run", "Show"]);
  await expect(page.locator(".nd-result-status")).toHaveText(["Not run", "Not run", "Not shown"]);
  await play.click();
  await page.getByRole("button", { name: "Register worker" }).click();
  const token = await page.getByLabel("Access token").inputValue();
  const id = page.url().split("/").at(-1)!;
  await expect(page.getByLabel("Active worker")).not.toHaveValue("");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Run all" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Queued/ })).toBeVisible();
  execFileSync("python3", ["-B", "workers/local/worker.py", "--once", "--notebook", id],
    { cwd: "../..", env: { ...process.env, MODELS_WORKER_TOKEN: token }, timeout: 30000 });
  await expect(page.locator(".nd-result .nb-table")).toHaveCount(2);
  const results = page.getByRole("region", { name: "Content viewer" });
  await expect(results.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  await expect(page.locator(".nd-result-status[data-state=Current]")).toHaveCount(3);
  await expect(play).toBeEnabled();
  await results.getByRole("button", { name: "Data", exact: true }).click();
  await expect(results.getByRole("table")).toHaveAccessibleName("clusters results");
  await expect(page.getByRole("button", { name: "Show map" })).toBeVisible();
  const sample = page.getByRole("table", { name: "features results" });
  await expect(sample.locator("tbody tr")).toHaveCount(5);
  const firstValue = sample.locator("tbody tr").first().locator("td").nth(1);
  await expect(firstValue).toHaveText(/^-?\d+\.\d{4}$/);
  const exact = await firstValue.getAttribute("title");
  await expect(page.locator(".nd-result .nd-fade")).toHaveCount(0);
  const options = await blockOptions(page, "features");
  await expect(options.getByRole("link", { name: "Download", exact: true })).toBeVisible();
  await expect(options.getByRole("button", { name: "Open results" })).toBeVisible();
  await page.keyboard.press("Escape");
  const footer = page.getByRole("button", { name: "Open results for features in side panel" });
  await footer.getByText("1–5 of 3,104 rows").click();
  await expect(options).toBeHidden();
  await expect(results.locator("tbody tr")).toHaveCount(100);
  await expect(results.locator("tbody tr").first().locator("td").nth(1)).toHaveText(exact!);
  await results.getByTitle("Next page").click();
  await expect(results.getByText(/101–200 of 3,104/)).toBeVisible();
  await expect(page.getByLabel("Notebook content")).toBeVisible();
  expect((await results.boundingBox())!.width).toBeCloseTo(page.viewportSize()!.width * .33, 1);
  await results.getByTitle("Last page").click();
  await expect(results.locator("tbody tr")).toHaveCount(4);
  await results.getByRole("button", { name: "Close features" }).click();
  await expect(page.locator(".nd-cell iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Show map" }).click();
  await expect(results.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  await results.getByRole("button", { name: "Close map" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish and share" });
  await (await blockOptions(page, "clusters")).getByRole("button", { name: "Publish dataset" }).click();
  await dialog.getByRole("button", { name: "Save private release" }).click();
  await expect(dialog.getByRole("link", { name: /View dataset/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await (await blockOptions(page, "map")).getByRole("button", { name: "Publish artifact" }).click();
  await dialog.getByLabel("Visibility").selectOption("public");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  const release = await dialog.getByRole("link", { name: /View artifact/ }).getAttribute("href");
  const artifactId = viewerId(release!.split("/").at(-1)!);
  await dialog.getByRole("button", { name: "Close" }).click();
  const visitor = await browser.newPage();
  let boots = 0;
  visitor.on("request", req => {
    if (req.isNavigationRequest() && new URL(req.url()).pathname.endsWith("/frame")) boots++;
  });
  await visitor.goto("/m/" + artifactId);
  await expect(visitor.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  expect(boots).toBe(1);
  const groups = visitor.frameLocator("iframe").getByRole("button", { name: /^Group / });
  await expect(groups).toHaveCount(6);
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-pressed", "true");
  await visitor.goto("/p/" + artifactId);
  await expect(visitor.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  await expect(visitor.getByText(/10 rows · Sample of 3,104 rows/)).toBeVisible();
  await expect(visitor.locator(".read-table tbody tr")).toHaveCount(10);
  await visitor.close();
  await (await blockOptions(page, "clusters")).getByRole("button", { name: "Open cluster.py" }).click();
  await page.getByRole("textbox", { name: "cluster.py" }).fill("raise ValueError('test failure')");
  await expect(page.locator(".nd-result-status[data-state=Stale]")).toHaveText(["Stale", "Stale"]);
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(page.locator(".nd-graph .nb-status")).toHaveText([/Current/, /Stale/, /Stale/]);
  await page.getByRole("region", { name: "clusters", exact: true }).getByRole("button", { name: "Run clusters" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Queued/ })).toBeVisible();
  execFileSync("python3", ["-B", "workers/local/worker.py", "--once", "--notebook", id],
    { cwd: "../..", env: { ...process.env, MODELS_WORKER_TOKEN: token }, timeout: 30000 });
  await expect(page.getByRole("alert")).toContainText("test failure");
  await expect(page.locator(".nd-cell iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Open results for map in side panel" }).click();
  await expect(results.frameLocator("iframe").getByText("3104 reporting units")).toBeVisible();
  await results.getByRole("button", { name: "Close map" }).click();
});

test("a run reports its status without moving the page", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_shift" } });
  const entry = "shift.notebook.md";
  const { id, revision } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '# Shift\n\n```sql id="first"\nSELECT 1\n```\n\nBetween\n\n```sql id="second" inputs=["first"]\nSELECT * FROM first\n```\n\nAfter\n',
  } } })).json();
  const run = (name: string, more: Partial<Run>): Run => ({ id: name, notebookId: id, revision, workerId: "w",
    status: "completed", createdAt: Date.now() - 1000, finishedAt: Date.now(), inputs: {}, outputs: ["first", "second"], ...more });
  let runs = [run("r1", { createdAt: 1, finishedAt: 2, progress: { steps: { first: 42, second: 1234 } } })];
  const sockets = new Set<WebSocketRoute>(); // Strict Mode opens a second one
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.routeWebSocket(/\/api\/v1\/events/, ws => {
    sockets.add(ws);
    ws.onClose(() => { sockets.delete(ws); });
    ws.send(JSON.stringify({ type: "presence", workers: ["w"] }));
  });
  await page.route("**/api/v1/workers", route => route.fulfill({ json: [{ id: "w", name: "Laptop", lastSeen: Date.now() }] }));
  await page.route("**/api/v1/runs?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    if (!params.has("output")) return route.fulfill({ json: runs });
    if (params.get("id") === "r2") await held;
    const n = Array.from({ length: 8 }, (_, i) => i + (params.get("id") === "r2" ? 100 : 0));
    return route.fulfill({ body: Buffer.from(arrow({ n, label: n.map(i => "Row " + i) })) });
  });
  const show = (next: Run[]) => {
    runs = next;
    for (const ws of sockets) ws.send(JSON.stringify({ type: "runs" }));
  };
  await page.goto("/notebook/" + id);
  await expect(page.locator(".nd-result .nb-table")).toHaveCount(2);

  await page.getByRole("button", { name: "Connect compute" }).click();
  await page.getByLabel("Active worker").selectOption("w");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Run all" })).toBeEnabled();
  await expect(page.locator(".nb-preview")).toHaveCount(0);
  const table = page.locator(".nd-result").getByRole("table", { name: "first results" });
  const cell = table.getByRole("cell").first();
  await expect(cell).toHaveCSS("text-align", "left");
  await expect(table.getByRole("columnheader", { name: "label" })).toHaveCSS("text-align", "left");
  await expect(table.getByRole("cell", { name: "Row 0" })).toHaveCSS("text-align", "left");
  const footer = page.locator(".nd-table-footer").first();
  const action = footer.getByText("Open results");
  await expect(action.locator("svg")).toHaveCount(0);
  const weight = await footer.locator(".nd-stats").evaluate(el => getComputedStyle(el).fontWeight);
  await expect(footer.getByText("first", { exact: true })).toHaveCSS("font-weight", weight);
  await expect(action).toHaveCSS("font-weight", weight);
  await page.mouse.move(0, 0);
  const background = await cell.evaluate(el => getComputedStyle(el).backgroundColor);
  const resting = await footer.evaluate(el => getComputedStyle(el).backgroundColor);
  const idle = await action.evaluate(el => getComputedStyle(el).backgroundColor);
  await cell.hover();
  await expect(cell).toHaveCSS("background-color", background);
  await expect(cell).not.toHaveAttribute("title");
  await expect(page.locator(".nd-rail").first()).toHaveCSS("opacity", "0");
  await footer.hover();
  await expect(footer).toHaveCSS("background-color", resting);
  await expect(action).not.toHaveCSS("background-color", idle);
  await page.mouse.move(0, 0);
  await expect(action).toHaveCSS("background-color", idle);
  await footer.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(action).not.toHaveCSS("background-color", idle);
  await footer.blur();

  // Record positions on every frame, so a brief jump counts too.
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const items = ".nb-head > :is(.nb-back, .nb-saved, .primary, .nb-more), .nb-title, .nb-page, .tiptap > *, .nd-result, .nd-rail";
    (function frame() {
      seen.add(JSON.stringify(Array.from(document.querySelectorAll(items), el => {
        const { x, y, height } = el.getBoundingClientRect();
        return [el.className, x, y, height];
      })));
      requestAnimationFrame(frame);
    })();
  });
  const positions = () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  const first = page.getByRole("region", { name: "first", exact: true });
  const progress = first.locator(".nd-table-footer .nd-progress");
  const cancel = first.getByRole("button", { name: "Cancel run" });
  const completed = page.locator(".nd-table-footer .nd-completed");
  const [before] = runs;
  const next = { finishedAt: undefined, outputs: [] };
  show([run("r2", { ...next, status: "queued" }), before]);
  await expect(progress).toContainText("Queued");
  await expect(cancel).toBeEnabled();
  await expect(page.locator(".nb-head")).not.toContainText("Queued");
  await expect(page.locator(".nb-head [role=status]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Run all" })).toBeDisabled();
  const reset = page.getByRole("button", { name: "Reset notebook results" });
  await expect(reset).toBeDisabled();
  show([run("r2", { ...next, status: "running", progress: { phase: "container" } }), before]);
  await expect(progress).toContainText("Starting container");
  show([run("r2", { ...next, status: "running", progress: { phase: "step", step: "first", at: Date.now() } }), before]);
  await expect(progress).toContainText(/Running[\d.]+ (ms|s)/);
  await expect(progress).toHaveAttribute("title", "Running first on Laptop.");
  await expect(page.locator(".nb-head")).not.toContainText("Running");
  const details = first.locator(".nd-table-footer .nd-stats");
  await expect(details).toHaveText("1–5 of 8 rows2 cols42 ms");
  show([run("r2", { ...next, status: "running", progress: { phase: "step", step: "second", at: Date.now() } }), before]);
  const second = page.getByRole("region", { name: "second", exact: true });
  await expect(second.locator(".nd-table-footer .nd-progress")).toContainText("Running");
  await expect(cancel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel run" })).toHaveCount(1);
  show([run("r2", { ...next, status: "running", progress: { phase: "uploading" } }), before]);
  await expect(second.locator(".nd-table-footer .nd-progress")).toContainText("Uploading results");
  show([run("r2", { progress: { steps: { first: 65_000 } } }), before]);
  await expect(completed).toContainText("Completed in");
  await expect(cancel).toHaveCount(0);
  // The old table and its details, until the new one loads.
  await expect(first.locator("tbody td").first()).toHaveText("0");
  await expect(details).toContainText("42 ms");
  release();
  await expect(first.locator("tbody td").first()).toHaveText("100");
  await expect(details).toHaveText("1–5 of 8 rows2 cols1 min 05 s");
  await expect(details).toBeInViewport({ ratio: 1 });
  await expect(completed).toHaveCount(0);
  expect(await positions()).toHaveLength(1);

  // A failure appears in its own cell, and stays put when the next run starts.
  const failed = run("r3", { status: "failed", outputs: [], progress: { phase: "step", step: "second" },
    error: "Traceback (most recent call last):\n  somewhere\nValueError: second: no such column" });
  show([failed, run("r2", {}), before]);
  const alert = page.getByRole("region", { name: "second", exact: true }).getByRole("alert");
  await expect(alert).toContainText("no such column");
  await expect(page.locator(".nd-result-status[data-state=Failed]")).toHaveText("Failed");
  await expect(page.locator(".nb-source").getByRole("alert")).toHaveCount(1);
  await expect(page.locator(".nb-head")).not.toContainText("failed");
  await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.clear());
  show([run("r4", { ...next, status: "queued" }), failed, run("r2", {}), before]);
  await expect(progress).toContainText("Queued");
  await expect(alert).toBeVisible();
  expect(await positions()).toHaveLength(1);

  await page.setViewportSize({ width: 390, height: 844 });
  const cancelled = page.waitForRequest(request => request.method() === "DELETE" && request.url().endsWith("runs?id=r4"));
  await cancel.click();
  await cancelled;
  await expect(page.locator(".nb-preview")).toHaveCount(0);
  show([run("r4", { status: "cancelled", outputs: [] }), before]);
  await expect(page.locator(".nd-progress, .nd-cancel")).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });

  // With no step to blame, the error goes above the notebook.
  show([run("r5", { status: "failed", outputs: [], progress: { phase: "container" }, error: "Docker is not running" }), before]);
  await expect(page.getByText("Run failed · Docker is not running")).toBeVisible();
  await first.locator(".nd-table-footer").click();
  await expect(page.locator(".nb-preview table")).toBeVisible();
  await expect(page.locator(".nb-preview").getByRole("cell", { name: "Row 0" })).toHaveCSS("text-align", "left");
  await reset.click();
  await expect(page.locator(".nb-preview, .nd-progress, .nb-table, [role=alert]")).toHaveCount(0);
  await expect(page.locator('.nd-result-status[data-state="Not run"]')).toHaveCount(2);
  await expect(page.getByLabel("first code")).toHaveText("SELECT 1");
  await expect(page.getByText("Between", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Notebook options" }).click();
  await page.getByText("Run history · 2").click();
  await expect(page.locator(".nb-history a[download]")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator('.nd-result-status[data-state="Not run"]')).toHaveCount(2);
  await expect(page.locator(".nd-progress, [role=alert]")).toHaveCount(0);
  show([run("r6", { createdAt: Date.now(), outputs: ["first"] }), ...runs]);
  await expect(first.locator("table")).toBeVisible();
  await expect(page.locator(".nb-preview")).toHaveCount(0);
  await expect(page.locator('.nd-result-status[data-state="Not run"]')).toHaveCount(1);
});

test("only an artifact with input data offers Results and Data", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_views" } });
  const entry = "views.notebook.md";
  const { id, revision } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="rows"\nSELECT 42 AS value\n```\n\n' +
      '```tsx id="chart" inputs=["rows"]\nexport default function Chart(){return <p>My chart</p>}\n```\n',
  } } })).json();
  await page.route("**/api/v1/runs?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("output") === "rows") return route.fulfill({ body: Buffer.from(arrow({ value: [42] })) });
    return route.fulfill({ json: [{ id: "run", notebookId: id, revision, workerId: "w", status: "completed",
      createdAt: 1, finishedAt: 2, inputs: {}, outputs: ["rows"] }] });
  });
  await page.goto("/notebook/" + id);
  const viewer = page.getByRole("region", { name: "Content viewer" });
  const table = page.getByRole("button", { name: "Open results for rows in side panel" });
  await expect(table).toBeVisible();
  await expect(viewer).toHaveCount(0);
  await table.click();
  await expect(viewer.getByRole("cell", { name: "42" })).toBeVisible();
  expect((await viewer.boundingBox())!.width).toBeCloseTo(page.viewportSize()!.width * .33, 1);
  await page.getByLabel("chart code", { exact: true }).focus();
  await expect(page.locator("iframe")).toHaveCount(0);
  const show = page.getByRole("button", { name: "Show chart", exact: true });
  await expect(show).toHaveText("Show");
  const rail = page.getByRole("region", { name: "chart", exact: true }).locator(".nd-rail");
  await page.mouse.move(0, 0);
  await expect(rail).toHaveCSS("opacity", "0");
  await show.hover();
  await expect(rail).toHaveCSS("opacity", "1");
  await expect(page.getByText("Not shown", { exact: true })).toBeVisible();
  await show.click();
  await expect(page.locator(".nd-result iframe")).toHaveCount(0);
  const footer = page.getByRole("button", { name: "Open results for chart in side panel" });
  await expect(footer.locator(".nd-stats")).toHaveText("ArtifactFrom rows");
  await expect(footer.locator(".nd-result-status[data-state=Current] svg")).toBeVisible();
  await expect(footer).toHaveAccessibleDescription("Current");
  await expect(footer.locator(".nd-open svg")).toHaveCount(0);
  const chart = viewer.frameLocator("iframe").getByText("My chart");
  await expect(chart).toBeVisible();
  await viewer.getByRole("button", { name: "Data", exact: true }).click();
  await expect(viewer.getByRole("cell", { name: "42" })).toBeVisible();
  await expect(viewer.locator("iframe")).toBeHidden();
  await viewer.getByRole("button", { name: "Results", exact: true }).click();
  await expect(chart).toBeVisible();
  await page.getByLabel("rows code", { exact: true }).click();
  await expect(chart).toBeVisible();
  await expect(page.locator(".nd-cell[aria-current=true]")).toHaveAccessibleName("chart");
  await table.click();
  await expect(page.locator(".nd-cell[aria-current=true]")).toHaveAccessibleName("rows");
  await expect(viewer.getByRole("cell", { name: "42" })).toBeVisible();
  await expect(viewer.getByRole("group", { name: "Artifact view" })).toHaveCount(0);
  expect((await viewer.boundingBox())!.width).toBeCloseTo(page.viewportSize()!.width * .33, 1);
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await table.click();
  const edge = page.getByRole("separator", { name: "Resize panels" });
  await edge.press("Home");
  await expect(edge).toHaveAttribute("aria-valuenow", "30");
  await footer.click();
  await expect(chart).toBeVisible();
  await expect(edge).toHaveAttribute("aria-valuenow", "30");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await page.getByRole("button", { name: "Reset notebook results" }).click();
  await expect(show).toBeVisible();
  await expect(page.getByText("Not shown", { exact: true })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("a local notebook explains how to run it without queuing", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_local" } });
  const entry = "clean.notebook.md";
  const { id } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '+++\nrun = "local"\n+++\n\n```input id="source" ref="raw/votes.csv"\n```\n\n' +
      '```python id="rows" inputs=["source"]\noutput(1)\n```\n',
  } } })).json();
  let requests = 0;
  await page.route("**/api/v1/notebooks/*/run", route => { requests++; return route.abort(); });
  await page.goto("/notebook/" + id);
  await expect(page.getByRole("region", { name: "Input source" })).toContainText("votes.csv");
  await page.getByRole("button", { name: "How to run locally", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("runs locally");
  expect(requests).toBe(0);
});

test("only this tab’s runs can open results, including inputs requested by Show", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_show" } });
  const entry = "show.notebook.md";
  const { id, revision } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="rows"\nSELECT 42 AS value\n```\n\n' +
      '```tsx id="plot" inputs=["rows"]\nexport default function Plot(){return <p>Plot</p>}\n```\n',
  } } })).json();
  let events: WebSocketRoute;
  await page.routeWebSocket(/\/api\/v1\/events/, ws => {
    events = ws;
    ws.send(JSON.stringify({ type: "presence", workers: ["w"] }));
  });
  const task = { id: "one", notebookId: id, revision, workerId: "w", status: "queued" as const,
    createdAt: 1, inputs: {}, outputs: [] };
  let runs: Run[] = [];
  await page.route("**/api/v1/workers", route => route.fulfill({ json: [{ id: "w", name: "Laptop" }] }));
  await page.route("**/api/v1/notebooks/*/run", route => {
    const next = runs.length ? { ...task, id: "three", createdAt: 5 } : task;
    runs = [next, ...runs];
    return route.fulfill({ json: next });
  });
  await page.route("**/api/v1/runs?*", route => {
    if (new URL(route.request().url()).searchParams.has("output")) {
      return route.fulfill({ body: Buffer.from(arrow({ value: [42] })) });
    }
    return route.fulfill({ json: runs });
  });
  await page.goto("/notebook/" + id);
  await openOptions(page);
  await page.getByLabel("Active worker").selectOption("w");
  await page.keyboard.press("Escape");
  const viewer = page.getByRole("region", { name: "Content viewer" });
  const request = page.waitForRequest("**/api/v1/notebooks/*/run");
  await page.getByRole("button", { name: "Show plot" }).click();
  expect((await request).postDataJSON()).toMatchObject({ target: "plot" });
  await expect(page.getByRole("region", { name: "plot", exact: true }).locator(".nd-table-footer .nd-progress")).toContainText("Queued");
  await expect(viewer).toHaveCount(0);
  async function refresh() {
    const response = page.waitForResponse("**/api/v1/runs?notebookId=*");
    events.send(JSON.stringify({ type: "runs" }));
    await response;
  }
  runs = [{ ...task, status: "completed", outputs: ["rows"], finishedAt: 2 }];
  await refresh();
  const plot = viewer.frameLocator("iframe").getByText("Plot");
  await expect(plot).toBeVisible();
  await page.keyboard.press("Escape");
  await refresh();
  await expect(viewer).toHaveCount(0);
  // A newer completion from another client updates the table but leaves this tab alone.
  runs = [{ ...runs[0], id: "two", createdAt: 3, finishedAt: 4 }, ...runs];
  await refresh();
  await expect(page.locator(".nd-result a[download], .nd-settings a[download]").first()).toHaveAttribute("href", /id=two/);
  await expect(viewer).toHaveCount(0);
  await page.getByRole("button", { name: "Reset notebook results" }).click();
  await expect(page.getByText("Not shown", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Run all" }).click();
  await expect(page.getByRole("region", { name: "rows", exact: true }).locator(".nd-table-footer .nd-progress")).toContainText("Queued");
  runs = [{ ...runs[0], status: "completed", createdAt: 5, finishedAt: 6, outputs: ["rows"] }, ...runs.slice(1)];
  await refresh();
  await expect(plot).toBeVisible();
  await expect(page.locator(".nd-result iframe")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".nd-result table")).toBeVisible();
  await expect(viewer).toHaveCount(0);
});

test("a saved artifact opens its working notebook", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_copy" } });
  const response = await page.request.post("/api/v1/artifacts", { data: {
    title: "Original", files: { "model.tsx": "export default function Model(){return <p>A standalone view</p>}" },
  } });
  const { id } = await response.json();
  await page.goto("/edit/" + id);
  await expect(page).toHaveURL(/\/notebook\/\w+\?focus=\w+$/);
  const cell = page.locator(".nd-cell");
  const show = cell.getByRole("button", { name: "Show main" });
  const open = cell.getByRole("button", { name: "Open results for main in side panel" });
  const right = page.getByRole("region", { name: "Content viewer" });
  await expect(show).toBeVisible();
  // A saved artifact now opens directly on its focused, rendered cell.
  await expect(open.locator(".nd-result-status[data-state=Current] svg")).toBeVisible();
  await expect(right.frameLocator("iframe").getByText("A standalone view")).toBeVisible();
  await expect(cell.locator("iframe")).toHaveCount(0);
  const box = right.locator(".nb-viewer-frame");
  const edge = page.getByRole("separator", { name: "Resize panels" });
  const bounds = (await box.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(await right.boundingBox()).toMatchObject({ y: 0, height });
  expect((await right.boundingBox())!.width).toBeCloseTo(width * .33, 1);
  expect(await right.locator("iframe").boundingBox()).toEqual(bounds);
  expect(bounds.x + bounds.width).toBe(width);
  expect(bounds.y + bounds.height).toBe(height);
  await expect(box).toHaveCSS("border-radius", "0px");
  await expect(right.getByRole("button", { name: "Publish artifact" })).toBeVisible();
  const middle = bounds.y + bounds.height / 2;
  const border = await right.evaluate(el => getComputedStyle(el).borderLeftColor);
  await page.mouse.move(bounds.x, middle);
  await expect(edge).toHaveCSS("cursor", "col-resize");
  await expect(right).toHaveCSS("border-left-color", border);
  await page.mouse.down();
  await page.mouse.move(width * .3, middle, { steps: 5 });
  await expect(right).toHaveCSS("border-left-color", border);
  await page.mouse.up();
  expect((await box.boundingBox())!.width).toBeGreaterThan(bounds.width);
  const pane = (await page.locator(".nb-page").boundingBox())!;
  const content = (await page.locator(".tiptap").boundingBox())!;
  expect(content.x - pane.x).toBeCloseTo(pane.x + pane.width - content.x - content.width, 1);
  await edge.press("ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", "35");
  await expect(right).not.toHaveCSS("border-left-color", border);
  await edge.dblclick();
  expect(await box.boundingBox()).toEqual(bounds);
  await expect(right.getByRole("button", { name: "Full screen" })).toHaveCount(0);
  await expect(cell).toBeVisible();
  await expect(edge).toHaveAttribute("aria-valuenow", "67");
  await edge.press("Home");
  await edge.press("ArrowRight");
  await edge.press("ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", "40");
  await page.keyboard.press("Escape");
  await expect(page.locator("iframe")).toHaveCount(0);
  await open.click();
  await expect(edge).toHaveAttribute("aria-valuenow", "40");
  await edge.press("ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", "45");
  await page.keyboard.press("Escape");
  await expect(right).toHaveCount(0);
  await expect((await blockOptions(page, "main")).getByText(/inline preview/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await open.click({ position: { x: 4, y: 4 } });
  await expect(right.frameLocator("iframe").getByText("A standalone view")).toBeVisible();
  await page.getByRole("button", { name: "Reset notebook results" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(show).toBeVisible();
  await page.getByRole("button", { name: "Show artifact", exact: true }).click();
  await expect(right.frameLocator("iframe").getByText("A standalone view")).toBeVisible();
  await page.reload();
  await expect(show).toBeVisible();
  await expect(cell.locator("iframe")).toHaveCount(0);
});

test("artifact checks follow live previews, edits and failures", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_preview_status" } });
  const entry = "preview.notebook.md";
  const code = "export default function Chart(){return <p>Ready</p>}";
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```tsx id="chart"\n' + code + '\n```\n',
  } } });
  await page.goto("/notebook/" + (await response.json()).id);
  const editor = page.getByLabel("chart code", { exact: true });
  const footer = page.getByRole("button", { name: "Open results for chart in side panel" });
  await page.getByRole("button", { name: "Show chart" }).click();
  await expect(footer).toHaveAccessibleDescription("Current");
  await page.keyboard.press("Escape");
  await editor.fill("export default function Chart(");
  await expect(footer).toHaveAccessibleDescription("Stale");
  await expect(page.locator(".nb-preview")).toHaveCount(0);
  await footer.click();
  await expect(footer).toHaveAccessibleDescription("Failed");
  await editor.fill(code.replace("Ready", "Updated"));
  await expect(page.frameLocator("iframe").getByText("Updated")).toBeVisible();
  await expect(footer).toHaveAccessibleDescription("Current");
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
  await page.goto("/notebook/" + id);
  await expect(page.getByRole("region", { name: "Input rows" })).toContainText("Unavailable");
  await expect(page.locator(".nd-result-status[data-state=Blocked]")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Run votes" })).toBeDisabled();
  const run = await page.request.post("/api/v1/notebooks/" + id + "/run", { data: { revision, workerId: "test" } });
  expect(run.status()).toBe(400);
  expect(await run.text()).toContain("Unavailable input");
});

test("Bubble edits and dragging a live cell preserve files, connections and execution order", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_drag" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const heading = page.locator(".tiptap > h1");
  await heading.dblclick({ position: { x: 18, y: 14 } });
  await page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: "Italic" }).click();
  await expect(heading.locator("em")).toHaveText("Which");
  const grip = page.getByRole("button", { name: "Drag or open block 6 menu" });
  const sql = page.getByRole("region", { name: "features", exact: true });
  await expect(sql.locator(".nd-result-status")).toHaveText("Not run");
  await expect(page.getByLabel("map code", { exact: true })).toBeEditable();
  await expect(sql.getByRole("button", { name: "Expand code for features" })).toBeVisible();
  await expect(sql.getByRole("button", { name: "Run features" })).toBeVisible();
  const details = sql.getByRole("button", { name: "Details for features" });
  await page.mouse.move(0, 0);
  const rail = sql.locator(".nd-rail");
  await expect(rail).toHaveCSS("opacity", "0");
  await sql.locator(".nd-source").hover();
  await expect(rail).toHaveCSS("opacity", "1");
  await expect(rail.locator(".nd-play")).toHaveText("Run");
  const before = await sql.boundingBox();
  const menu = await blockOptions(page, "features");
  await expect(menu.getByRole("button", { name: "Open features.sql" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Copy code for features" })).toBeVisible();
  const input = menu.getByLabel("votes24");
  await expect(input).toBeChecked();
  await input.uncheck();
  await expect(input).not.toBeChecked();
  await input.check();
  expect(await sql.boundingBox()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(details).toBeFocused();
  await details.click();
  await heading.click();
  await expect(menu).toBeHidden();
  await sql.hover();
  await grip.click();
  await menu.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("alert")).toContainText('unknown input "features"');
  await grip.dragTo(heading, { targetPosition: { x: 18, y: 1 }, steps: 8 });
  await expect(page.locator(".tiptap > :first-child .nd-cell")).toHaveAttribute("aria-label", "features");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Drag or open block 1 menu" }).press("Enter");
  await menu.getByRole("button", { name: "Duplicate" }).click();
  await expect.poll(() => page.locator(".nd-cell").evaluateAll(cells =>
    cells.map(cell => cell.getAttribute("aria-label")))).toEqual([
      "features", "features2", "Input votes16", "Input votes20", "Input votes24", "clusters", "map",
    ]);
  await autosaved(page);
  await page.reload();
  await expect(heading.locator("em")).toHaveText("Which");
  await expect(sql.locator(".cm-line").first()).toContainText("SELECT");
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(page.locator(".nd-graph strong")).toHaveText(["features", "features2", "clusters", "map"]);
  await openFile(page, "clusters.notebook.md");
  const text = await page.getByRole("textbox", { name: "clusters.notebook.md" }).inputValue();
  expect(text).toContain('id="features2" src="./features.sql" inputs=["votes16","votes20","votes24"]');
  expect(text).toContain('id="clusters" src="./cluster.py" inputs=["features"]');
  expect(text).toContain('id="map" src="./map.tsx" inputs=["clusters"]');
});

test("clear a heading, insert a query with slash and save inline edits", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_slash" } });
  await page.goto("/library");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "Blank notebook" }).click();
  await expect(page.locator(".tiptap > h1")).toHaveCount(0);
  await expect(page.locator(".tiptap")).toBeFocused();
  expect(await page.locator(".tiptap > p").evaluate(p => getComputedStyle(p, "::before").content)).toBe("none");
  await page.keyboard.type("# My heading");
  await page.locator(".tiptap h1").click({ position: { x: 1, y: 14 } });
  await page.keyboard.press("Backspace");
  await expect(page.locator(".tiptap > p")).toHaveText("My heading");
  await page.locator(".tiptap > p").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("/sql");
  await expect(page.getByRole("menuitem", { name: "SQL" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".nd-code")).toBeVisible();
  await openOptions(page);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".nd-code")).toHaveCount(0);
  await openOptions(page);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  const area = page.getByLabel("query code", { exact: true });
  await area.fill("SELECT 12");
  await area.pressSequentially("3 AS value");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("Private · Revision 2", { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".tiptap > p")).toHaveText("My heading");
  await expect(page.getByLabel("query code", { exact: true })).toHaveText("SELECT 123 AS value");
  await expect(page.getByRole("button", { name: "Add block at end" })).toHaveCount(0);
  const pane = (await page.locator(".nb-page").boundingBox())!;
  const below = () => page.mouse.click(pane.x + pane.width / 2, pane.y + pane.height - 40);
  await below();
  await below();
  await expect(page.locator(".tiptap > p")).toHaveCount(2);
  await expect(page.locator(".nb-saved")).toHaveText("Saved");
  await page.keyboard.type("A note below the query");
  await expect(page.locator(".tiptap > p").last()).toHaveText("A note below the query");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/python");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("analysis code", { exact: true })).toContainText(/pyarrow/);
});

test("writing between cells keeps their actions and edits attached to the right code", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_prose" } });
  const entry = "write.notebook.md";
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="one"\nSELECT 1\n```\n\n```sql id="two"\nSELECT 2\n```\n',
  } } });
  await page.goto("/notebook/" + (await response.json()).id);
  const first = page.locator(".tiptap > .cell").first();
  await expect(page.getByLabel("two code", { exact: true })).toBeVisible();
  const rect = (await first.boundingBox())!;
  await page.mouse.click(rect.x + 50, rect.y + rect.height + 8);
  await expect(page.locator(".tiptap > :nth-child(2)")).toHaveJSProperty("tagName", "P");
  await expect(page.locator(".nb-saved")).toHaveText("Saved");
  await page.getByLabel("two code", { exact: true }).fill("SELECT 22");
  await page.locator(".tiptap > p").click();
  await page.keyboard.type("Second query");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.locator(".nb-saved")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator(".tiptap > :nth-child(2)")).toHaveText("Second query");
  const paragraphs = page.locator(".tiptap > p");
  const text = (await paragraphs.boundingBox())!;
  for (const y of [text.y - 4, text.y + text.height + 4]) {
    await page.mouse.click(text.x + 50, y);
    await expect(paragraphs).toHaveCount(1);
    await expect(paragraphs).toHaveText("Second query");
  }
  await expect(page.getByLabel("one code", { exact: true })).toHaveText("SELECT 1");
  await expect(page.getByLabel("two code", { exact: true })).toHaveText("SELECT 22");
});

test("rich edits preserve unsupported Markdown and keep its remote content inert", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_markdown" } });
  await page.goto("/library");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "Blank notebook" }).click();
  const requests: string[] = [];
  await page.route("https://example.invalid/**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  const raw = '<img src="https://example.invalid/example.png">\n\n[Read more](https://example.invalid/link)';
  await openFile(page, "index.notebook.md");
  const file = page.getByRole("textbox", { name: "index.notebook.md" });
  await file.fill(raw + '\n\n```sql id="example"\nSELECT 1\n```\n\n# Notes\n');
  await expect(page.locator(".nd-original")).toContainText("Read more");
  await expect(page.locator(".nd-original img, .nd-original a")).toHaveCount(0);
  await page.locator(".tiptap > h1").click();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorOffset)).toBe(5);
  await page.keyboard.type(" on the query");
  await expect(file).toHaveValue(raw + '\n\n```sql id="example"\nSELECT 1\n```\n\n# Notes on the query\n');
  await page.locator(".nd-original .nd-prose").click();
  const markdown = page.getByRole("textbox", { name: "Edit Markdown" });
  await expect(markdown).toHaveValue(raw);
  await markdown.fill(raw.replace("Read more", "Updated text"));
  await expect(file).toHaveValue(/Updated text/);
  await markdown.press("Escape");
  await expect(page.locator(".nd-original")).toContainText("Updated text");
  await page.getByRole("button", { name: "Edit in Files" }).click();
  await expect(file).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test("Python keeps its indentation, highlighting and file through collapse and reload", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_python" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  await (await blockOptions(page, "clusters")).getByRole("button", { name: "Open cluster.py" }).click();
  const python = page.getByRole("textbox", { name: "cluster.py", exact: true });
  await python.fill("def example():");
  await page.keyboard.press("Enter");
  const line = 'return "' + "x".repeat(110) + '"';
  await page.keyboard.insertText(line);
  const lines = python.locator(".cm-line");
  await expect(lines).toHaveCount(2);
  await expect.poll(() => lines.last().textContent()).toBe("    " + line);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator(".nb-head").evaluate(el => el.clientHeight)).toBeLessThan(65);
  await python.hover();
  await expect(lines.first().locator("span").first()).toHaveText("def");
  await expect(lines.first()).toHaveCSS("white-space", "pre");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const snippet = page.getByLabel("clusters code", { exact: true });
  await expect(snippet).toContainText(line);
  await page.getByRole("button", { name: "Details for clusters" }).click();
  await page.getByRole("button", { name: "Hide code for clusters" }).click();
  await expect(snippet).toBeHidden();
  await (await blockOptions(page, "clusters")).getByRole("button", { name: "Show code for clusters" }).click();
  await expect(snippet).toBeVisible();
  await autosaved(page);
  await page.reload();
  await openFile(page, "cluster.py");
  await expect(python.locator(".cm-line")).toHaveText(["def example():", "    " + line]);
});

test("the viewer replaces files and links and returns to the current preview", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_panels" } });
  const entry = "demo.notebook.md";
  const lines = Array.from({ length: 25 }, (_, i) => "// Line " + i).join("\n");
  const view = 'export default function View(){return <p>First version</p>}';
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '[Source](./view.tsx) · [Reference](https://example.invalid/manual)\n\n' +
      '```tsx id="chart" src="./view.tsx"\n```\n\n' +
      '```tsx id="inline"\n' + lines + '\n' + view + '\n```\n',
    "view.tsx": lines + "\n" + view,
  } } });
  const { id } = await response.json();
  let requests = 0;
  await page.route("https://example.invalid/**", route => {
    requests++;
    return route.fulfill({ contentType: "text/html", body: "<p>Reference page</p>" });
  });
  await page.goto("/notebook/" + id);
  const right = page.getByRole("region", { name: "Content viewer" });
  const notebook = page.getByRole("region", { name: "Notebook", exact: true });
  const file = right.getByRole("textbox", { name: "view.tsx", exact: true });
  await expect(right).toHaveCount(0);
  await expect(notebook.getByRole("textbox", { name: "Notebook content" })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  const snippet = page.getByLabel("chart code");
  const inline = page.getByLabel("inline code", { exact: true });
  const openSource = async () => (await blockOptions(page, "chart")).getByRole("button", { name: "Open view.tsx" }).click();
  await expect(page.locator(".nd-source .nd-fade")).toHaveCount(2);
  for (const [name, code] of [["chart", snippet], ["inline", inline]] as const) {
    const toggle = page.getByRole("region", { name, exact: true }).locator("button.nd-eyebrow");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle.locator("span")).toHaveText(["tsx", name]);
    const weight = await toggle.locator(".nd-identity").evaluate(el => getComputedStyle(el).fontWeight);
    await expect(toggle.locator(".nd-language")).toHaveCSS("font-weight", weight);
    const cell = page.getByRole("region", { name, exact: true });
    const before = (await cell.boundingBox())!.height;
    await code.locator(".cm-line").first().click();
    await expect(code).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect((await cell.boundingBox())!.height).toBeGreaterThan(before + 250);
    await expect(right).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  await snippet.fill(lines + "\n" + view.replace("First", "Edited"));
  await openSource();
  await expect(file).toContainText("Edited version");
  await expect(inline).toContainText("First version");
  expect(requests).toBe(0);
  await notebook.getByRole("button", { name: "Reference", exact: true }).click();
  await expect(right.frameLocator("iframe").getByText("Reference page")).toBeVisible();
  await notebook.getByRole("button", { name: "Source", exact: true }).click();
  await file.fill(view.replace("First", "Second"));
  await expect(snippet).toContainText("Second version");
  await expect(page.locator(".nd-source .nd-fade")).toHaveCount(0);
  const files = page.getByRole("button", { name: "Notebook files" });
  const remove = page.getByRole("button", { name: "Delete file" });
  await files.click();
  await expect(remove).toBeVisible();
  await page.keyboard.press("Escape");
  await right.getByRole("button", { name: "Show artifact" }).click();
  const chart = right.getByRole("group", { name: "chart" });
  await expect(chart.frameLocator("iframe").getByText("Second version")).toBeVisible();
  await files.click();
  await expect(remove).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openSource();
  await expect(file).toBeVisible();
  await expect(right.getByRole("button", { name: "Publish artifact" })).toHaveCount(0);
  await (await blockOptions(page, "chart")).getByRole("button", { name: "Open view.tsx" }).click();
  await expect(right.getByRole("tablist")).toHaveCount(0);
  await expect(file).toContainText("Second version");
  await right.getByRole("button", { name: "Back to results" }).click();
  await expect(chart).toBeVisible();
  await expect(right.getByRole("button", { name: "Data" })).toHaveCount(0);
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(right.getByText("Execution order")).toBeVisible();
  await right.getByRole("button", { name: "Back to results" }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(right.getByRole("button", { name: "Close chart" })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(right).toBeInViewport();
  await expect(notebook).toBeInViewport();
  await expect(chart).toBeVisible();
  await page.getByRole("button", { name: "Reset notebook results" }).click();
  await expect(right).toHaveCount(0);
  await openSource();
  await expect(file).toContainText("Second version");
  await page.keyboard.press("Escape");
  await expect(right).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("code follows the active cell and its results while chevrons keep comparisons open", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_compare" } });
  const entry = "compare.notebook.md";
  const sql = Array.from({ length: 24 }, (_, i) => "SELECT " + i + ";").join("\n");
  const { id, revision } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="one" src="./shared.sql"\n```\n\n' +
      '```sql id="two"\n' + sql + '\n```\n\n```sql id="short"\nSELECT 1\n```\n',
    "shared.sql": sql,
  } } })).json();
  await page.route("**/api/v1/runs?*", route => {
    if (new URL(route.request().url()).searchParams.has("output")) {
      return route.fulfill({ body: Buffer.from(arrow({ value: [42] })) });
    }
    return route.fulfill({ json: [{ id: "run", notebookId: id, revision, workerId: "w", status: "completed",
      createdAt: 1, finishedAt: 2, inputs: {}, outputs: ["one", "two"] }] });
  });
  await page.goto("/notebook/" + id);
  const cell = (name: string) => page.getByRole("region", { name, exact: true });
  const toggle = (name: string) => cell(name).locator("button.nd-eyebrow");
  const edit = (name: string) => cell(name).locator(".cm-line").first().click();
  await edit("one");
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "true");
  const secondLine = cell("two").locator(".cm-line").first();
  await secondLine.evaluate(line => line.scrollIntoView({ block: "center" }));
  const before = (await secondLine.boundingBox())!.y;
  await edit("two");
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "false");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "true");
  expect((await secondLine.boundingBox())!.y).toBeCloseTo(before, 0);
  await cell("two").getByRole("button", { name: /Open results for two/ }).click();
  const viewer = page.getByRole("region", { name: "Content viewer" });
  await viewer.getByRole("cell", { name: "42" }).click();
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "true");
  await cell("one").getByRole("button", { name: /Open results for one/ }).click();
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await toggle("two").click();
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "true");
  await edit("short");
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "false");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "true");
  await edit("two");
  await edit("one");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "true");
  await toggle("two").press("Enter");
  await expect(toggle("two")).toHaveAttribute("aria-expanded", "false");
  await expect(toggle("one")).toHaveAttribute("aria-expanded", "true");
});

test("the viewer keeps the selected file while focus moves between code cells", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_focus" } });
  const entry = "focus.notebook.md";
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="query"\nSELECT 1\n```\n\n' +
      '```sql id="original" src="./shared.sql"\n```\n\n' + "Notes\n\n".repeat(30) +
      '```sql id="copy" src="./shared.sql"\n```\n',
    "shared.sql": "SELECT 2",
  } } });
  const { id } = await response.json();
  await page.goto("/notebook/" + id);
  const selected = page.locator(".nd-cell[aria-current=true]");
  const query = page.getByRole("textbox", { name: "query code" });
  const right = page.getByRole("region", { name: "Content viewer" });
  await query.focus();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await (await blockOptions(page, "query")).getByRole("button", { name: "Open results" }).click();
  await expect(selected).toHaveAccessibleName("query");
  await (await blockOptions(page, "copy")).getByRole("button", { name: "Open shared.sql" }).click();
  await expect(selected).toHaveAccessibleName("copy");
  await expect(page.getByRole("button", { name: "Run copy from file" })).toBeVisible();
  await expect(query).not.toBeInViewport();
  await query.click();
  await expect(query).toBeFocused();
  await expect(selected).toHaveAccessibleName("copy");
  const original = page.getByLabel("original code", { exact: true });
  await original.focus();
  await expect(selected).toHaveAccessibleName("copy");
  await expect(right.getByRole("button", { name: "Run copy from file" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(right).toHaveCount(0);
  await query.click();
  await expect(right).toHaveCount(0);
  await expect(selected).toHaveCount(0);
  await original.fill("SELECT 20");
  await expect(page.getByLabel("copy code", { exact: true })).toHaveText("SELECT 20");
  await expect(right).toHaveCount(0);
  await autosaved(page);
  await page.reload();
  await expect(original).toHaveText("SELECT 20");
  await openFile(page, "shared.sql");
  await expect(page.getByRole("textbox", { name: "shared.sql", exact: true })).toHaveText("SELECT 20");
});

test("dragging a viewer tab beside the notebook and back keeps both drafts", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_move_tab" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const left = page.getByRole("tablist", { name: "Notebook tabs" });
  const right = page.getByRole("region", { name: "Content viewer" });
  const notebook = page.getByRole("textbox", { name: "Notebook content" });
  const file = page.getByRole("textbox", { name: "cluster.py", exact: true });
  const grip = left.getByRole("tab", { name: "cluster.py" }).or(right.getByTitle("cluster.py", { exact: true }));
  const drop = page.locator(".nb-drop");
  await expect(notebook).toBeVisible();
  await openFile(page, "cluster.py");
  await file.fill("print(42)");
  await expect(left).toHaveCount(0);
  await expect(drop).toHaveCount(0);
  async function drag(cancel = false) {
    await grip.hover();
    const bounds = (await grip.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(bounds.x + 10, bounds.y + 60, { steps: 5 });
    await expect(drop).toBeVisible();
    if (cancel) await page.keyboard.press("Escape");
    else {
      const target = (await drop.boundingBox())!;
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 });
    }
    await page.mouse.up();
    await expect(drop).toHaveCount(0);
  }
  await drag(true);
  await expect(left).toHaveCount(0);
  await drag();
  await expect(right).toHaveCount(0);
  await expect(left.getByRole("tab")).toHaveText(["Notebook", "cluster.py"]);
  await expect(notebook).toBeHidden();
  await expect(file).toHaveText("print(42)");
  await drag();
  await expect(left).toHaveCount(0);
  await expect(right.locator(".nb-context-name")).toHaveText("cluster.py");
  await drag();
  await grip.press("Home");
  await expect(notebook).toBeVisible();
  await expect(page.getByLabel("clusters code")).toHaveText("print(42)");
  await page.getByRole("button", { name: "Execution graph" }).click();
  await grip.click();
  await expect(page.getByText("Execution order")).toBeVisible();
  await drag();
  await expect(left).toHaveCount(0);
  await expect(right.locator(".nb-context-name")).toHaveText("cluster.py");
  await expect(right.getByRole("tablist")).toHaveCount(0);
  await expect(file).toHaveText("print(42)");
  await expect(notebook).toBeVisible();
  await drag();
  await page.getByRole("button", { name: "Execution graph" }).click();
  await left.getByRole("button", { name: "Close cluster.py" }).click();
  await expect(left).toHaveCount(0);
  await expect(notebook).toBeVisible();
  await expect(page.getByText("Execution order")).toBeVisible();
});

test("consecutive drags grab the input beside the grip after cells remount", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_grips" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const inputs = page.locator(".nd-binding");
  const names = inputs.locator(".nd-identity");
  await expect(names).toHaveText(["votes16", "votes20", "votes24"]);
  const grip = (n: number) => page.getByRole("button", { name: "Drag or open block " + n + " menu" });
  await grip(5).dragTo(inputs.first(), { targetPosition: { x: 24, y: 2 }, steps: 6 });
  await expect(names).toHaveText(["votes24", "votes16", "votes20"]);

  // Use the visible block's position, so a displaced grip can't mask a bad hit target.
  const input = inputs.nth(1);
  await input.hover();
  const handle = (await grip(4).boundingBox())!;
  const source = (await input.boundingBox())!;
  const target = (await inputs.last().boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, source.y + 20);
  await page.mouse.down();
  await page.mouse.move(target.x + 24, target.y + target.height - 2, { steps: 6 });
  await expect(page.locator(".ghost")).toHaveText("Input · votes16");
  await page.mouse.up();
  await expect(names).toHaveText(["votes24", "votes20", "votes16"]);
});

test("a drag scrolls the notebook panel and Escape cancels without changing the draft", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_scroll" } });
  await page.setViewportSize({ width: 1050, height: 520 });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  await page.getByRole("button", { name: "Execution graph" }).click();
  const pane = page.locator("[data-notebook-scroll]");
  const grip = page.getByRole("button", { name: "Drag or open block 1 menu" });
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(220, 510, { steps: 6 });
  await expect(page.locator(".marker")).toBeVisible();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeGreaterThan(50);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".marker")).toHaveCount(0);
  await expect(page.getByText("Execution order")).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(1);
  await expect(page.locator(".tiptap > :first-child")).toHaveText("Which counties moved together?");
});

test("the notebook heading wraps and its state avatar survives a rename", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_heading" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const heading = page.getByRole("heading", { name: "County swing clusters", level: 1 });
  const title = page.getByLabel("Notebook title");
  await expect(heading.getByRole("textbox")).toHaveValue("County swing clusters");
  const id = page.url().split("/").at(-1);
  const avatar = page.locator(".nb-heading img");
  await expect.poll(() => avatar.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const src = (await avatar.getAttribute("src"))!;
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", src.replace("header.svg", "tab.svg"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTitle("Edit title", { exact: true }).click();
  await expect(title).toBeFocused();
  const name = "Where did the closest elections change between 2016 and 2024?";
  await title.fill(name);
  expect(await title.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth === el.clientWidth)).toBe(true);
  await title.press("Enter");
  await expect(page.locator(".tiptap")).toBeFocused();
  await expect(page).toHaveTitle(name + " · Models");
  await autosaved(page);
  await page.reload();
  await expect(title).toHaveValue(name);
  await expect(avatar).toHaveAttribute("src", src);
  await page.getByRole("link", { name: "My Library", exact: true }).click();
  const item = page.locator('a[href="/notebook/' + id + '"]');
  await expect(item).toContainText(name);
  await expect(item.locator("img")).toHaveAttribute("src", src);
});

test("customize a notebook avatar without creating a source revision", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_avatar" } });
  await page.goto("/notebook?import");
  await page.getByRole("button", { name: "Try county clustering" }).click();
  const trigger = page.getByRole("button", { name: "Change notebook avatar" });
  const image = trigger.locator("img");
  const original = (await image.getAttribute("src"))!;
  const path = new URL(page.url()).pathname;
  const state = original.includes("/TX/") ? "WA" : "TX";
  const prefix = "/avatars/" + state + "/mint/Wink/Cowboy/";
  const dialog = page.getByRole("dialog", { name: "Notebook avatar" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 375, height: 740 });
  await trigger.click();
  await dialog.getByLabel("State", { exact: true }).selectOption(state);
  for (const name of ["mint", "Wink", "Cowboy"]) await button(name).click();
  expect(await dialog.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true);
  await button("Save avatar").click();
  await expect(image).toHaveAttribute("src", prefix + "header.svg");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", prefix + "tab.svg");
  await page.reload();
  await trigger.click();
  await button("Reset").click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(image).toHaveAttribute("src", prefix + "header.svg");
  await page.getByRole("link", { name: "My Library", exact: true }).click();
  const item = page.locator('a[href="' + path + '"]');
  await expect(item.locator("img")).toHaveAttribute("src", prefix + "header.svg");
  expect((await (await page.request.get("/api/v1/notebooks/" + path.split("/").at(-1))).json()).revision).toBe("1");
  await item.click();
  await trigger.click();
  await button("Reset").click();
  await button("Save avatar").click();
  await expect(image).toHaveAttribute("src", original);
});

test("autosave groups revisions, retries a failed save and finishes before leaving", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_autosave" } });
  const entry = "auto.notebook.md";
  const { id } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: { [entry]: "# Notes\n" } } })).json();
  const path = "/api/v1/notebooks/" + id;
  const revision = (n: number) => page.getByText("Private · Revision " + n, { exact: true });
  await page.goto("/notebook/" + id);
  await expect(page.locator(".tiptap")).toBeVisible();
  const title = page.getByLabel("Notebook title");
  await title.fill("One");
  await expect(revision(2)).toHaveCount(1);
  await title.fill("Two");
  await expect(revision(3)).toHaveCount(1);
  expect((await page.request.get(path + "?revision=2")).status()).toBe(404);
  expect((await page.request.get(path + "?revision=1")).status()).toBe(200);

  // Cmd/Ctrl + S keeps the current revision.
  await title.press("ControlOrMeta+s");
  await title.fill("Three");
  await expect(revision(4)).toHaveCount(1);
  expect((await page.request.get(path + "?revision=3")).status()).toBe(200);

  await page.route("**" + path, route => route.request().method() === "PUT" ? route.abort() : route.fallback());
  await title.fill("Four");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await page.unroute("**" + path);
  await autosaved(page);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Leaving right after an edit saves it without asking.
  await title.fill("Five");
  await page.getByRole("link", { name: "My Library", exact: true }).click();
  await expect(page.locator('a[href="/notebook/' + id + '"]')).toContainText("Five");
});

test("an imported notebook lists files that differ from GitHub", async ({ page }, info) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_github" } });
  const entry = "demo.notebook.md";
  const files: Record<string, string> = {
    [entry]: '# Demo\n\n```sql id="close" src="./close.sql"\n```\n', "close.sql": "SELECT 1\n",
  };
  const sha = "a".repeat(40), tree = "b".repeat(40);
  const blobs = Object.fromEntries(Object.keys(files).map((path, i) => [String(i + 1).repeat(40), path]));
  let requests = 0;
  await page.route("https://api.github.com/**", route => {
    requests++;
    const url = route.request().url();
    if (url.includes("/commits/")) return route.fulfill({ json: { sha, commit: { tree: { sha: tree } } } });
    if (url.includes("/git/trees/")) return route.fulfill({ json: { truncated: false,
      tree: Object.entries(blobs).map(([sha, path]) => ({ path, sha, size: files[path].length, mode: "100644", type: "blob" })) } });
    return route.fulfill({ body: files[blobs[url.split("/").at(-1)!]] });
  });
  await page.goto("/notebook?import");
  await page.getByText("Import from GitHub or a folder").click();
  await page.getByLabel("Public GitHub repository").fill("team/research");
  await page.getByRole("button", { name: "Find notebooks" }).click();
  await page.getByLabel("Notebook path").selectOption(entry);
  await page.getByRole("button", { name: "Review files" }).click();
  await page.getByRole("button", { name: "Import notebook" }).click();
  await expect(page.getByLabel("close code")).toContainText("SELECT 1");
  await autosaved(page);
  const status = page.getByRole("button", { name: /Differs from GitHub/ });
  await expect(status).toHaveCount(0);
  const imported = requests;

  await openFile(page, "close.sql");
  const file = page.getByRole("textbox", { name: "close.sql", exact: true });
  await file.fill("SELECT 2\n");
  await expect(status).toHaveText("GitHub · 1 changed");
  await autosaved(page);
  await page.reload();
  await status.click();
  const list = page.locator("#nb-github");
  await expect(list.getByRole("listitem")).toHaveText(["close.sqlEdited"]);
  await expect(list.getByRole("link", { name: "close.sql" }))
    .toHaveAttribute("href", "https://github.com/team/research/blob/" + sha + "/close.sql");
  await page.screenshot({ path: info.outputPath("github.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("github-phone.png") });
  await page.keyboard.press("Escape");
  await openFile(page, "close.sql");
  await file.fill("SELECT 1\n");
  await expect(status).toHaveCount(0);
  expect(requests).toBe(imported);
});

test("notebook links pin a release, fork the visible source and restore without changing the draft", async ({ page, browser }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "history_" + Date.now() } });
  const entry = "story.notebook.md";
  const path = "/api/v1/notebooks";
  const create = await page.request.post(path, { data: {
    entry, title: "Report", files: { [entry]: "# Published story", "unrelated.md": "Never shared" },
  } });
  const first = await create.json();
  const editor = "/notebook/" + first.id;
  const publish = async (label: string) => {
    await page.goto(editor);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Publish and share" });
    await dialog.getByRole("button", { name: (label === "Publish" ? "Publish" : "Manage") + " notebook Report" }).click();
    await dialog.getByLabel("Visibility").selectOption("unlisted");
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: label, exact: true }).click();
    return (await dialog.getByRole("link", { name: /View notebook/ }).getAttribute("href"))!;
  };
  const url = await publish("Publish");
  const next = await page.request.put(path + "/" + first.id, { data: { ...first, files: {
    ...first.files, [entry]: "# New working draft",
  } } });
  expect(next.ok()).toBeTruthy();
  const visitor = await browser.newPage();
  try {
    await visitor.goto(url);
    await expect(visitor.getByRole("heading", { name: "Published story" })).toBeVisible();
    await expect(visitor.getByText("New working draft")).toHaveCount(0);
    await visitor.request.post("/api/dev/sign-in", { data: { userId: "reader_" + Date.now() } });
    await visitor.reload();
    await visitor.getByRole("button", { name: "Remix", exact: true }).click();
    await visitor.waitForURL("**/notebook/*");
    const copy = await (await visitor.request.get(path + "/" + visitor.url().split("/").at(-1))).json();
    expect(Object.keys(copy.files)).toEqual([entry]);
    expect(copy.files[entry]).toContain("# Published story");
    expect(await publish("Update published version")).toBe(url);
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "New working draft" })).toBeVisible();
    const options = page.getByRole("button", { name: "More", exact: true });
    await options.click();
    await page.getByRole("link", { name: /Previous version/ }).click();
    await expect(page.getByText("Viewing v1")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remix", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Copy .* link/ })).toHaveCount(0);
    await options.click();
    page.once("dialog", d => d.accept());
    await page.getByRole("button", { name: "Restore v1" }).click();
    await expect(page.getByText("Viewing v1")).toHaveCount(0);
    await options.click();
    await expect(page.locator(".viewer-meta")).toContainText("notebook · v3");
    await visitor.goto(url);
    await expect(visitor.getByRole("heading", { name: "Published story" })).toBeVisible();
    expect((await (await page.request.get(path + "/" + first.id)).json()).files[entry]).toBe("# New working draft");
  } finally { await visitor.close(); }
});

test("a grouped update keeps each publication's audience", async ({ page, browser }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "group_" + Date.now() } });
  const entry = "report.notebook.md";
  const path = "/api/v1/notebooks";
  const first = await (await page.request.post(path, { data: { entry, files: { [entry]: "# First" } } })).json();
  async function release(title: string, visibility: string) {
    const response = await page.request.post("/api/v1/publications", { data: {
      notebookId: first.id, revision: first.revision, kind: "notebook", name: "Entire notebook",
      title, visibility, sharing: "full", confirmed: true, tables: [],
    } });
    expect(response.status()).toBe(201);
    return "/api/v1/publications/" + (await response.json()).id;
  }
  const internal = await release("Internal", "private");
  const shared = await release("Shared", "unlisted");
  const updated = await page.request.put(path + "/" + first.id, { data: { ...first, files: { [entry]: "# Second" } } });
  expect(updated.ok()).toBeTruthy();
  await page.goto("/notebook/" + first.id);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish and share" });
  await dialog.getByText("Update multiple publications").click();
  await dialog.getByRole("checkbox", { name: /Internal.*private/ }).check();
  await dialog.getByRole("checkbox", { name: /Shared.*unlisted/ }).check();
  await dialog.getByRole("button", { name: "Approve and update selected (2)" }).click();
  await expect(dialog.getByText(/updated to v2/)).toHaveCount(2);
  expect(await (await page.request.get(internal)).json()).toMatchObject({ version: 2, visibility: "private" });
  const visitor = await browser.newContext();
  try {
    expect((await visitor.request.get(internal)).status()).toBe(404);
    expect(await (await visitor.request.get(shared)).json()).toMatchObject({
      version: 2, visibility: "unlisted", source: { files: { [entry]: expect.stringContaining("Second") } },
    });
  } finally { await visitor.close(); }
});

test("review and clear a saved intermediate without running a worker", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "clear_intermediates" } });
  const entry = "counts.notebook.md";
  const { id, revision } = await (await page.request.post("/api/v1/notebooks", { data: { entry, files: {
    [entry]: '```sql id="raw"\nselect 1 as votes\n```\n\n```sql id="total" inputs=["raw"]\nselect sum(votes) from raw\n```\n\nEnd',
  } } })).json();
  const { worker, token } = await (await page.request.post("/api/v1/workers", { data: { name: "Test" } })).json();
  const path = "/api/v1/notebooks/" + id + "/run";
  const headers = { authorization: "Bearer " + token };
  await page.request.post(path, { data: { workerId: worker.id, revision } });
  const job = await (await page.request.post("/api/v1/workers", { headers, data: { action: "claim" } })).json();
  const table = Buffer.from(arrow({ votes: [1] })).toString("base64");
  expect((await page.request.post("/api/v1/workers", { headers, data: {
    action: "complete", id: job.id, lease: job.lease, outputs: { raw: table, total: table },
    schemas: { raw: { rows: 1, columns: ["votes (int64)"] } },
  } })).status()).toBe(204);
  await page.goto("/notebook/" + id);
  await expect(page.locator(".nd-result .nb-table")).toHaveCount(2);
  await page.locator(".tiptap > p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/clear");
  await page.getByRole("menuitem", { name: "Free up space" }).click();
  const cell = page.getByRole("region", { name: "Free up space clear" });
  const clear = cell.getByRole("button", { name: "Free up space", exact: true });
  const dialog = cell.getByRole("dialog");
  await expect(clear).toBeVisible();
  await expect(dialog).toBeHidden();
  expect((await clear.boundingBox())!.width).toBeLessThan((await cell.boundingBox())!.width / 2);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/notebooks/*/run", async route => {
    await wait;
    await route.continue();
  }, { times: 1 });
  await clear.click();
  await expect(dialog.getByRole("status")).toHaveText("Checking saved copies…");
  await expect(clear).toBeEnabled();
  await expect(page.getByRole("button", { name: "Run all", exact: true })).toBeEnabled();
  const loading = await dialog.boundingBox();
  release();
  await expect(dialog).toContainText("Run all uses these tables without saving copies");
  await expect(dialog.getByRole("listitem").filter({ hasText: "raw" })).toContainText("Saved");
  expect(await dialog.boundingBox()).toEqual(loading);
  await cell.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".nd-result .nb-table")).toHaveCount(2);
  await clear.click();
  await dialog.getByRole("button", { name: /^Delete / }).click();
  await expect(cell.getByRole("status")).toContainText("Freed");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator(".nd-result-status[data-state=Cleared]")).toHaveCount(1);
  await page.locator(".nd-schema summary").click();
  await expect(page.locator(".nd-schema code")).toHaveText("votes (int64)");
  await expect(page.locator(".nd-result-status[data-state=Current]")).toHaveCount(1);
  await expect(page.getByRole("table", { name: "total results" })).toBeVisible();
  await expect(page.locator(".nb-head .nb-storage")).toContainText("25 MiB");
});

test("notebook link hints open one released artifact or dataset with the notebook's access", async ({ page, browser }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "links_" + Date.now() } });
  const entry = "demo.notebook.md";
  const book = await (await page.request.post("/api/v1/notebooks", { data: {
    title: "Field report", entry, files: { [entry]: [
      '# Report notes',
      '```sql id="counts"\nselect 42 as votes\n```',
      '```tsx id="first"\nexport default function First(){return <p>First chart</p>}\n```',
      '```tsx id="us-map" inputs=["counts"]\nimport {selectedTable} from "@models/data";\n' +
        'const table = await selectedTable();\nexport default function MapView(){return <p>{table?.rows[0]?.votes} votes</p>}\n```',
    ].join("\n\n") },
  } })).json();
  const { worker, token } = await (await page.request.post("/api/v1/workers", { data: { name: "Test" } })).json();
  const headers = { authorization: "Bearer " + token };
  await page.request.post("/api/v1/notebooks/" + book.id + "/run", { data: { workerId: worker.id, revision: book.revision } });
  const job = await (await page.request.post("/api/v1/workers", { headers, data: { action: "claim" } })).json();
  expect((await page.request.post("/api/v1/workers", { headers, data: {
    action: "complete", id: job.id, lease: job.lease, outputs: { counts: Buffer.from(arrow({ votes: [42] })).toString("base64") },
  } })).status()).toBe(204);
  const published = await page.request.post("/api/v1/publications", { data: {
    notebookId: book.id, revision: book.revision, kind: "notebook", name: "Entire notebook",
    title: book.title, visibility: "unlisted", sharing: "full", confirmed: true, tables: ["counts"], runId: job.id,
  } });
  expect(published.status()).toBe(201);
  const { id, version } = await published.json();
  const visitor = await browser.newPage();
  try {
    const path = "/m/field-report-" + id;
    await visitor.goto("/m/old-title-" + id + "?lite");
    await expect(visitor).toHaveURL(url => url.pathname === path && url.searchParams.has("lite"));
    const pages = visitor.getByRole("button", { name: "3 other pages", exact: true });
    const menu = visitor.getByRole("navigation", { name: "Pages", exact: true });
    await pages.click();
    await expect(menu.getByRole("link")).toHaveCount(4);
    const map = "/m/us-map-" + id;
    const table = "/m/counts-" + id;
    await expect(menu.getByRole("link", { name: /us-map/ })).toHaveAttribute("href", map);
    await expect(menu.getByRole("link", { name: /counts/ })).toHaveAttribute("href", table);
    await menu.getByRole("link", { name: /us-map/ }).click();
    await expect(visitor.frameLocator("iframe").getByText("42 votes")).toBeVisible();
    await expect(visitor.locator('link[rel=canonical]')).toHaveAttribute("href", new URL(map, visitor.url()).href);
    await pages.click();
    await expect(menu.getByRole("link", { name: "us-map", exact: true })).toHaveAttribute("aria-current", "page");
    await menu.getByRole("link", { name: /Field report/ }).click();
    await expect(visitor.getByRole("heading", { name: "Report notes" })).toBeVisible();
    await visitor.goto(table);
    await expect(visitor.getByRole("cell", { name: "42" })).toBeVisible();
    await expect(visitor.locator("iframe")).toHaveCount(0);
    expect((await visitor.request.get(map + "?version=99")).status()).toBe(404);
    expect((await page.request.post("/api/v1/publications/" + id + "/withdraw", { data: { version } })).status()).toBe(204);
    for (const url of [map, table]) expect((await visitor.request.get(url)).status()).toBe(404);
  } finally { await visitor.close(); }
});

test("publishing choices separate notebook links from standalone releases on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.request.post("/api/dev/sign-in", { data: { userId: "publisher_" + Date.now() } });
  const entry = "report.notebook.md";
  const files = { [entry]: '```tsx id="map"\nexport default function MapView(){return <p>Map</p>}\n```' };
  const book = await (await page.request.post("/api/v1/notebooks", { data: { title: "Report", entry, files } })).json();
  await page.goto("/notebook/" + book.id);
  const open = page.getByRole("button", { name: "Publish", exact: true });
  const dialog = page.getByRole("dialog", { name: "Publish and share" });
  const fits = async () => expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await open.click();
  await expect(dialog).toContainText("private hosted draft");
  await dialog.getByRole("button", { name: "Publish artifact map" }).click();
  await expect(dialog.getByLabel("Include")).toHaveValue("final");
  await dialog.getByLabel("Visibility").selectOption("unlisted");
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel("Include").selectOption("full");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await fits();
  await dialog.getByRole("button", { name: "All publications" }).click();
  await dialog.getByRole("button", { name: "Publish notebook Report" }).click();
  await expect(dialog.getByLabel("Visibility")).toHaveValue("private");
  await dialog.getByLabel("Visibility").selectOption("unlisted");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  const report = await dialog.getByRole("link", { name: "View notebook Report" }).getAttribute("href");
  const map = report!.replace("report-", "map-");
  const link = dialog.getByRole("link", { name: "View artifact map" });
  await expect(link).toHaveAttribute("href", map);
  await fits();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (url: string) => { document.body.dataset.copied = url; },
    } });
  });
  await dialog.getByRole("button", { name: "Copy artifact map link" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", new URL(map, page.url()).href);
  await dialog.getByRole("button", { name: "Close" }).click();
  const updated = await page.request.put("/api/v1/notebooks/" + book.id, { data: { ...book,
    files: { [entry]: files[entry].replace('id="map"', 'id="draft"') },
  } });
  expect(updated.ok()).toBeTruthy();
  await page.reload();
  await open.click();
  await dialog.getByText("Share links (2)").click();
  await expect(link).toHaveAttribute("href", map);
  await expect(dialog.getByRole("button", { name: "Publish artifact draft" })).toBeVisible();
  await fits();
  await dialog.getByRole("button", { name: "Publish artifact draft" }).click();
  await dialog.getByRole("button", { name: "Save private release" }).click();
  await expect(dialog.getByText("Only you can open these links.")).toBeVisible();
  const standalone = await dialog.getByRole("link", { name: "View artifact draft" }).getAttribute("href");
  expect(standalone!.split("-").at(-1)).not.toBe(report!.split("-").at(-1));
  await expect(dialog.getByRole("link")).toHaveCount(1);
});
