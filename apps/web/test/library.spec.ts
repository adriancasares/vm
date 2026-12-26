import { expect, test } from "@playwright/test";

// Run against the separate prototype worktree. Only write private test data.
test.use({ baseURL: process.env.VIEWER_TEST_URL ?? "http://localhost:2730" });

test("the brand and main navigation stay aligned across pages", async ({ page }) => {
  await page.goto("/");
  const wordmark = page.getByRole("link", { name: "Models", exact: true });
  await expect(wordmark).toHaveCSS("font-family", /Rubik/);
  await expect(wordmark).toHaveCSS("font-weight", "500");
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("href", "/favicon.svg");
  await expect(wordmark.locator("img")).toHaveAttribute("src", "/favicon.svg");
  const create = page.locator(".masthead").getByRole("button", { name: "Create" });
  await expect(create).toBeVisible();
  await expect(create).toHaveCSS("font-family", /Rubik/);
  await expect(create).toHaveCSS("font-weight", "500");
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
  const remix = bar.getByRole("button", { name: "Remix", exact: true });
  await remix.click();
  await expect(bar.getByText("Sign in to remix")).toBeVisible();
  await bar.getByRole("button", { name: "Sign in", exact: true }).click();
  await bar.getByLabel("Local user ID").fill("remix_" + Date.now());
  await bar.getByRole("button", { name: "Sign in locally" }).click();
  await expect(bar.getByText("Sign in to remix")).toHaveCount(0);
  await expect(page).toHaveURL(dataset);
  await remix.click();
  await expect(page).toHaveURL(/\/notebook\/\w+$/);
  await expect(page.getByLabel("Notebook title")).toHaveValue("US states and electoral votes");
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
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Artifact", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create" });
  await expect(dialog.getByLabel("Title")).toHaveCSS("font-family", /Lato/);
  await dialog.getByLabel("Title").fill("Example chart");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/notebook\/\w+\?focus=/);
  await expect(page.frameLocator("iframe").first().getByText("Hello from a model")).toBeVisible({ timeout: 15_000 });
  const notebook = page.url();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish and share", exact: true });
  for (const kind of ["artifact", "notebook"]) {
    if (kind === "notebook") {
      await publish.getByRole("button", { name: "All publications" }).click();
    }
    await publish.getByRole("button", { name: "Publish " + kind + " Example chart" }).click();
    await publish.getByRole("button", { name: "Save private release" }).click();
    const href = await publish.getByRole("link", { name: "View " + kind }).getAttribute("href");
    expect(href).toMatch(/^\/m\/example-chart-\w+$/);
    const viewer = await page.context().newPage();
    await viewer.goto(href!);
    await expect(viewer.getByRole("heading", { name: "Example chart" })).toBeVisible();
    await expect(viewer.getByRole("link", { name: "Edit notebook" })).toBeHidden();
    await viewer.getByRole("button", { name: "More", exact: true }).click();
    await viewer.getByRole("link", { name: "Edit notebook" }).click();
    await expect(viewer).toHaveURL(kind === "artifact" ? notebook : notebook.split("?")[0]);
    await viewer.close();
  }
  await publish.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "My Library" }).click();
  await expect(page.locator(".book-title")).toContainText("Example chart");
  await page.getByLabel("Publication status").selectOption("published");
  await expect(page.locator(".book-title")).toHaveCount(0);
  await page.getByRole("link", { name: "Explore" }).click();
  await expect(page.locator(".recent-strip h3")).toHaveCount(3);
  await expect(page.locator(".recent-strip h3").first()).toHaveText("Example chart");
  const artifact = page.locator('.recent-strip [data-kind="artifact"]');
  await artifact.getByRole("button").click();
  await expect(page.locator(".recent-strip article").first()).toHaveAttribute("data-kind", "artifact");
  await page.reload();
  await expect(page.locator(".recent-strip article").first()).toHaveAttribute("data-kind", "artifact");
});

test("Create stays visible on a phone and uploads open as private notebooks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post("/api/dev/sign-in", { data: { userId: "mobile_" + Date.now() } });
  await page.goto("/");
  await page.getByRole("link", { name: "Notebooks", exact: true }).click();
  const create = page.getByRole("button", { name: "Create", exact: true });
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.click();
  await page.getByRole("button", { name: "Dataset from file" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "example.csv", mimeType: "text/csv", buffer: Buffer.from("state,count\nNY,8\n"),
  });
  await page.getByRole("button", { name: "Create notebook" }).click();
  await expect(page).toHaveURL(/\/notebook\/\w+$/);
  await page.goto("/library/files");
  await page.getByRole("button", { name: "Star example.csv" }).click();
  await expect(page.getByRole("button", { name: "Star example.csv" })).toBeEnabled();
  await page.getByRole("link", { name: "Starred" }).click();
  await expect(page.locator(".content-grid h3")).toHaveText(["example.csv"]);
});
