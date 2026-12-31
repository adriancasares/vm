import { expect, test } from "@playwright/test";
import { hello, publish, session } from "./browser";

// Set VIEWER_TEST_URL to test another running app. Signs in as new local accounts.
test.use({ baseURL: process.env.VIEWER_TEST_URL ?? "http://localhost:2700" });

test("the brand and main navigation stay aligned across pages", async ({ page }) => {
  await page.goto("/");
  const wordmark = page.getByRole("link", { name: "Models", exact: true });
  await expect(wordmark).toHaveCSS("font-family", /Rubik/);
  await expect(wordmark).toHaveCSS("font-weight", "500");
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("href", "/favicon.svg");
  await expect(wordmark.locator("img")).toHaveAttribute("src", "/favicon.svg");
  await expect(page.locator(".browse-heading h1")).toHaveCSS("font-family", /Lato/);
  const cardTitle = page.locator(".content-item h3").first();
  await expect(cardTitle).toHaveCSS("font-family", /Lato/);
  await expect(cardTitle).toHaveCSS("font-weight", "700");
  const left = await wordmark.evaluate(node => node.getBoundingClientRect().left);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Docs" }).click();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Docs");
  expect(await wordmark.evaluate(node => node.getBoundingClientRect().left)).toBeCloseTo(left);
});

test("the source notebook leaves the dataset description on the table page", async ({ page }) => {
  await page.goto("/p/USPres2024Co");
  await expect(page.locator(".release-description")).toContainText("3,144 mapped reporting units");
  const bar = page.locator(".viewer-bar");
  await bar.getByRole("button", { name: "5 other pages", exact: true }).click();
  await bar.getByRole("link", { name: "Full Notebook", exact: true }).click();
  await expect(page.locator(".notebook-editor")).toContainText("How the reporting units line up");
  await expect(page.locator(".release-description")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Coverage is partial");
});

test("switching between tables keeps the first result visible until the next is ready", async ({ page }) => {
  await page.goto("/p/USPres2024Co");
  const table = page.getByRole("table", { name: "returns.y2024 results" });
  await expect(table).toBeVisible();
  await page.getByRole("button", { name: "5 other pages" }).click();
  const request = page.waitForRequest(/download.*table=units/);
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route(/download.*table=units/, async route => { await gate; await route.continue(); });
  await page.getByRole("link", { name: "units", exact: true }).click();
  await request;
  try { await expect(table).toBeVisible(); }
  finally { resume(); }
  await expect(page.getByRole("table", { name: "units results" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeHidden();
});

test("the side panel and page identify and download the same dataset", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/p/USPres2024Co");
  const heading = page.locator(".table-heading");
  await expect(heading).toContainText("Computed in Python from counts, units");
  await expect(heading).toContainText("datasets/USPres2024Co@1");
  await heading.getByRole("link", { name: "US presidential elections by county" }).click();
  const input = page.getByRole("region", { name: "Input counts" });
  await input.getByRole("button", { name: "Preview rows" }).click();
  await input.getByRole("button", { name: /Open results for counts/ }).click();
  const table = page.locator(".release-table");
  const checkSource = async () => {
    await expect(table.getByRole("heading", { level: 3, name: "counts" })).toBeVisible();
    await expect(table).toContainText("datasets/MEDSLV20Data@1");
    await expect(table.getByRole("link", { name: "Download", exact: true })).toHaveAttribute("download", "counts.arrow");
  };
  await checkSource();
  await expect(page.locator(".nb-preview .nb-context-name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Close counts" })).toBeVisible();
  await table.getByRole("button", { name: "Copy dataset ID" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("datasets/MEDSLV20Data@1");
  const search = table.getByRole("searchbox");
  await search.fill("no such reporting unit");
  await expect(table.getByText("No rows match your search.")).toBeVisible();
  await table.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeFocused();
  await expect(table.locator("tbody tr")).toHaveCount(25);
  await page.getByRole("button", { name: "5 other pages" }).click();
  await page.getByRole("link", { name: "counts", exact: true }).click();
  await expect(page.locator(".published-data")).toBeVisible();
  await checkSource();
  const pending = page.waitForEvent("download");
  await table.getByRole("link", { name: "Download", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("counts.arrow");
  expect(await download.failure()).toBeNull();
});

test("the compact viewer keeps sharing and notebook navigation usable on a phone", async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/p/USStates2024");
  const dataset = page.url();
  const bar = page.locator(".viewer-bar");
  const fits = async () => {
    await expect(bar).toBeVisible();
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= 60)).toBe(true);
  };
  await fits();
  await bar.getByRole("button", { name: "Copy dataset link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(dataset);
  const pages = bar.getByRole("button", { name: "4 other pages", exact: true });
  const menu = bar.getByRole("navigation", { name: "Pages", exact: true });
  const links = menu.getByRole("link");
  const order = () => links.evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).href));
  const current = menu.locator('[aria-current="page"]');
  await pages.click();
  await expect(current).toHaveAccessibleName("US states and electoral votes");
  const paths = await order();
  expect(paths.slice(0, 2)).toEqual([dataset + "?view=notebook", dataset]);
  await expect(links.locator(".page-cover:not(:empty)")).toHaveCount(paths.length);
  await expect(current.locator(".page-cover")).toBeInViewport();
  await menu.getByRole("link", { name: "Full Notebook", exact: true }).click();
  await expect(page.locator(".nb-heading h1")).toBeVisible();
  await fits();
  await bar.getByRole("button", { name: "Copy source link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(dataset + "?view=notebook");
  await bar.getByRole("button", { name: "More", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Notebook files" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar.getByRole("button", { name: "Notebook files" })).toBeHidden();
  await pages.click();
  await expect(current).toHaveAccessibleName("Full Notebook");
  expect(await order()).toEqual(paths);
  await menu.getByRole("link", { name: "US states and electoral votes", exact: true }).click();
  await expect(page).toHaveURL(dataset);
  await expect(bar.getByRole("button", { name: "Remix" })).toHaveCount(0);
});

test("public links, saved datasets and notebook authorship", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Explore", "My Library", "Docs"]);
  await expect(page.getByText("Your recent work")).toHaveCount(0);
  await page.goto("/p/USStates2024");
  await expect(page).toHaveURL(/\/m\/us-states-and-electoral-votes-USStates2024$/);
  await expect(page.locator(".viewer-bar h1")).toHaveCSS("font-family", /Figtree/);
  await page.getByLabel("Search rows").fill("Michigan");
  await expect(page.locator("#published-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "4 other pages", exact: true }).click();
  await page.getByRole("link", { name: "Full Notebook", exact: true }).click();
  await expect(page.locator(".viewer-title > div > button")).toHaveCSS("font-family", /Figtree/);
  const more = page.getByRole("button", { name: "More", exact: true });
  const files = page.getByRole("button", { name: "Notebook files" });
  const graph = page.getByRole("button", { name: "Execution graph" });
  await expect(files).toBeHidden();
  await expect(graph).toBeHidden();
  await more.press("Enter");
  await graph.press("Enter");
  await expect(page.getByRole("heading", { name: "Execution order" })).toBeVisible();
  await expect(graph).toBeHidden();
  await more.click();
  await files.click();
  await page.getByRole("button", { name: "geography.notebook.md" }).click();
  await expect(files).toBeHidden();
  await expect(page.getByRole("textbox", { name: "geography.notebook.md" })).toHaveAttribute("readonly", "");
  await expect(page.locator(".nb-heading h1")).toHaveCSS("font-family", /Lato/);
  await page.request.post("/api/dev/sign-in", { data: { userId: "library_" + Date.now() } });
  await page.goto("/?type=dataset");
  const star = page.getByRole("button", { name: "Star US states and electoral votes" });
  await star.click();
  await expect(star).toBeEnabled();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "My Library" }).click();
  await page.getByRole("link", { name: "Starred" }).click();
  await expect(page.locator(".content-grid h3")).toHaveText(["US states and electoral votes"]);
  await page.getByRole("link", { name: "Explore" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByText("Your recent work")).toHaveCount(0);
});

test("desktop publication choices are private to the signed-in owner", async ({ page }) => {
  const path = "/api/v1/library?section=published";
  expect((await page.request.get(path)).status()).toBe(401);
  const account = await session(page, "picker_" + Date.now());
  const { id } = await publish(page, account, hello, { title: "Election chart" });
  const response = await page.request.get(path);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toEqual({ account, publications: [
    { id, title: "Election chart", kind: "artifact", visibility: "private" },
  ] });
  const other = await session(page, "other_" + Date.now());
  expect(await (await page.request.get(path)).json()).toEqual({ account: other, publications: [] });
});

test("My Library lists owned pages on a phone without a way to edit them on the site", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/library");
  await expect(page.getByText("Sign in to see your publications")).toBeVisible();
  const account = await session(page, "library_" + Date.now());
  await page.goto("/library");
  await expect(page.locator(".empty-list")).toContainText("votermodels open");
  const chart = await publish(page, account, hello, { title: "Example chart" });
  await publish(page, account, hello, { title: "Shared chart", visibility: "public" });
  await page.reload();
  const titles = page.locator(".book-title");
  await expect(titles).toHaveText(["Shared chart", "Example chart"]);
  await expect(page.locator(".masthead").getByRole("button", { name: "Create" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const filter = page.getByLabel("Filter publications");
  await filter.selectOption("private");
  await expect(titles).toHaveText(["Example chart"]);
  await filter.selectOption("dataset");
  await expect(titles).toHaveCount(0);
  await filter.selectOption("all");
  await titles.filter({ hasText: "Example chart" }).click();
  await expect(page).toHaveURL(chart.url);
  await expect(page.frameLocator("iframe").getByText("Hello from a model")).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".recent-strip h3").first()).toHaveText("Example chart");
});

test("old editor, notebook and file links lead somewhere useful", async ({ page }) => {
  const { id, url } = await publish(page, await session(page, "retired"), hello);
  await page.goto("/edit/" + id);
  await expect(page).toHaveURL(url);
  for (const path of ["/notebook", "/notebook/abc", "/notebooks", "/files", "/library/files"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/library");
  }
  for (const path of ["/mcp", "/docs/agents", "/api/v1/notebooks", "/api/v1/artifacts", "/api/v1/datasets"]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
});
