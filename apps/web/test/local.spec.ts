import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, userId: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Local user ID").fill(userId);
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await expect(page.getByText(userId.toLowerCase(), { exact: true })).toBeVisible();
}

async function create(page: Page, starter = "hello", source?: string, visibility = "private") {
  await page.getByRole("button", { name: "New artifact" }).click();
  await page.getByLabel("Visibility").selectOption(visibility);
  await page.getByLabel("Start from").selectOption(starter);
  await page.getByLabel("Title").fill("Browser test");
  if (source) await page.locator('textarea[name="source"]').fill(source);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/edit/*");
  return page.url();
}

test("docs use Lato for article text and Figtree for navigation and tables", async ({ page }) => {
  await page.goto("/docs/data-availability");
  const article = page.locator(".docs-page article");
  for (const selector of ["h1", "h2", "h3", "h4"]) {
    const heading = article.locator(selector).first();
    await expect(heading).toHaveCSS("font-family", /Lato/);
    await expect(heading).toHaveCSS("font-weight", "700");
  }
  await expect(article.locator("p").first()).toHaveCSS("font-family", /Lato/);
  await expect(article.locator("td").first()).toHaveCSS("font-family", /Figtree/);
  await expect(page.locator(".docs-toc h2")).toHaveCSS("font-family", /Figtree/);
  await expect(page.locator(".docs-nav a").first()).toHaveCSS("font-family", /Figtree/);
  await expect(page.locator(".masthead nav a").first()).toHaveCSS("font-family", /Figtree/);
});

test("the agent guide and component gallery follow the docs heading style", async ({ page }) => {
  await page.goto("/docs/agents");
  await expect(page.locator(".agent-guide h1")).toHaveCSS("font-family", /Lato/);
  await expect(page.locator(".agent-guide h2").first()).toHaveCSS("font-family", /Lato/);
  await page.goto("/docs/component-gallery?component=Typography");
  await expect(page.locator(".section-heading h1")).toHaveCSS("font-family", /Lato/);
  const example = page.getByRole("article", { name: "Typography" });
  await expect(example.locator(".component-caption h2")).toHaveCSS("font-family", /Lato/);
  await expect(example.getByText("A closer race")).toHaveCSS("font-family", /Lato/);
  await expect(example.getByText("A closer race")).toHaveCSS("font-weight", "700");
});

test("a page load restores a missing session cache from the signed session token", async ({ page }) => {
  await signIn(page, "cache_refresh");
  const browser = page.context();
  const name = "better-auth.session_data";
  await browser.clearCookies({ name });
  expect((await browser.cookies()).some(cookie => cookie.name === name)).toBe(false);
  await page.goto("/datasets");
  await expect(page.getByRole("button", { name: "cache_refresh" })).toBeVisible();
  expect((await browser.cookies()).some(cookie => cookie.name === name)).toBe(true);
});

test("local IDs reopen private previews and keep them out of other accounts", async ({ page }) => {
  await signIn(page, "Preview_owner");
  const editor = await create(page);
  const url = editor.replace("/edit/", "/m/");
  await page.goto(url);
  const heading = page.frameLocator("iframe").getByRole("heading");
  await expect(heading).toHaveText("Hello from a model");
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(page.locator("iframe")).toHaveAttribute("src", "http://127.0.0.1:8788/frame");
  await page.context().clearCookies();
  await signIn(page, "preview_reader");
  const response = await page.goto(url);
  expect(response?.status()).toBe(404);
  expect(await response?.text()).not.toContain("Hello from a model");
  await page.context().clearCookies();
  await signIn(page, "preview_owner");
  await page.goto(url);
  await expect(heading).toHaveText("Hello from a model");
  await page.getByRole("link", { name: "Edit code" }).click();
  await expect(page).toHaveURL(editor);
  await expect(page.locator(".cm-content")).toContainText("Hello from a model");
});

test("old viewer links follow renames without exposing private titles or indexing query variants", async ({ page, browser, baseURL }) => {
  await signIn(page, "viewer_urls");
  const editor = await create(page);
  const id = editor.split("/").pop();
  const publish = `/api/v1/artifacts/${id}/publish`;
  const legacy = `/m/${id}`;
  const first = `/m/2028-state-swing-${id}`;
  const current = `/m/${encodeURIComponent("são-paulo")}-${id}`;
  const reader = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    const denied = await reader.request.get(legacy, { maxRedirects: 0 });
    expect(denied.status()).toBe(404);
    expect(denied.headers().location).toBeUndefined();

    expect((await page.request.post(publish, { data: { visibility: "public", title: "2028 — State Swing!" } })).ok()).toBe(true);
    expect((await reader.request.get(first, { maxRedirects: 0 })).status()).toBe(200);
    expect((await page.request.post(publish, { data: { title: "São Paulo" } })).ok()).toBe(true);

    const query = "?lite&region=1&region=2";
    for (const old of [legacy, first]) {
      const response = await reader.request.get(old + query, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(new URL(response.headers().location!, baseURL).href).toBe(baseURL + current + query);
    }
    await reader.goto(first + query);
    await expect(reader).toHaveURL(baseURL + current + query);
    await expect(reader.locator('link[rel="canonical"]')).toHaveAttribute("href", baseURL + current);
    await expect(reader.locator('meta[property="og:url"]')).toHaveAttribute("content", baseURL + current);
    await expect(reader.locator("iframe")).toHaveAttribute("src", /#lite$/);
  } finally {
    await reader.close();
  }
});

test("the saved swingometer loads synthetic data and responds to host controls", async ({ page }) => {
  await signIn(page, "preview_map");
  const editor = await create(page, "swing");
  await expect(page.locator(".cm-content")).toContainText("@models/map");
  await expect(page.frameLocator("iframe").locator("canvas")).toBeVisible();
  await page.goto(editor.replace("/edit/", "/m/"));
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("canvas")).toBeVisible();
  await expect(frame.getByText("23 Democratic")).toBeVisible();
  await page.getByRole("slider").press("End");
  await expect(frame.getByText("23 Democratic")).toHaveCount(0);
});

async function holdResources(page: Page, pattern: string, type: string) {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route(pattern, async route => {
    if (route.request().resourceType() === type) await wait;
    await route.continue();
  });
  return release;
}

test("main navigation waits for hover or focus before prefetching", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  const datasets = page.locator('link[rel="prefetch"][href="/datasets.data"]');
  const components = page.locator('link[rel="prefetch"][href="/docs/component-gallery.data"]');
  await expect(datasets).toHaveCount(0);
  await main.getByText("Datasets").hover();
  await expect(datasets).toHaveCount(1);
  await expect(components).toHaveCount(0);
  await main.getByText("Components").focus();
  await expect(components).toHaveCount(1);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("slow page changes show progress over the current page until the next page is ready", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  const progress = page.getByRole("progressbar", { name: "Loading page" });
  await expect(progress).toHaveCount(0);
  const release = await holdResources(page, "**/datasets.data*", "fetch");
  try {
    await main.getByText("Datasets").click();
    await expect(progress).toBeVisible();
    await expect(progress).toHaveCSS("height", "2px");
    await expect(main.getByText("Artifacts")).toHaveAttribute("aria-current", "page");
  } finally {
    release();
  }
  await expect(main.getByText("Datasets")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".navigation-progress")).toHaveCount(0);
});

test("the editor has its split layout before CodeMirror starts", async ({ page }) => {
  await signIn(page, "editor_layout");
  const editor = await create(page);
  const release = await holdResources(page, "http://localhost:2700/**", "script");
  try {
    await page.goto(editor, { waitUntil: "commit" });
    const stage = page.locator(".stage");
    await expect(page.locator(".workspace")).toHaveCSS("display", "grid");
    await expect(page.locator(".cm-editor")).toHaveCount(0);
    const before = await stage.boundingBox();
    expect(before!.height).toBeGreaterThan(0);
    release();
    await expect(page.locator(".cm-editor")).toBeVisible();
    await expect(stage).toHaveCSS("opacity", "1");
    expect(await stage.boundingBox()).toEqual(before);
    const divider = page.getByRole("separator", { name: "Resize panels" });
    await divider.press("ArrowRight");
    await expect(divider).toHaveAttribute("aria-valuenow", "50");
    expect((await stage.boundingBox())!.width).toBeLessThan(before!.width);
    await divider.dblclick();
    expect(await stage.boundingBox()).toEqual(before);
  } finally {
    release();
  }
});

for (const width of [390, 1440]) {
  test(`the viewer keeps the same sandbox and layout across hydration at ${width}px`, async ({ page }) => {
    await signIn(page, "preview_early");
    const editor = await create(page, "swing");
    await expect(page.locator("iframe")).toBeVisible();
    await page.setViewportSize({ width, height: 844 });
    const url = editor.replace("/edit/", "/m/");
    const shell = "http://127.0.0.1:8788/frame";
    let requests = 0;
    page.on("request", request => {
      if (request.url() === shell) requests++;
    });

    // Hold host scripts until the cross-origin frame has already fired load.
    const release = await holdResources(page, "http://localhost:2700/**", "script");
    const loaded = page.waitForEvent("framenavigated", frame => frame.url() === shell);
    const response = await page.goto(url, { waitUntil: "commit" });
    const stage = page.locator(".local-preview");
    const iframe = stage.locator("iframe");
    try {
      expect(await response!.text()).toContain("<iframe");
      await (await loaded).waitForLoadState("load");
      await expect(iframe).toHaveAttribute("loading", "eager");
      await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
      await expect(stage.getByRole("status")).toHaveCount(0);
      const before = await stage.boundingBox();
      const original = await iframe.elementHandle();
      release();
      await expect(page.getByRole("slider")).toBeVisible();
      await expect(page.frameLocator("iframe").locator("canvas")).toBeVisible();
      expect(await original.evaluate(node => node.isConnected)).toBe(true);
      expect(await stage.boundingBox()).toEqual(before);
      expect(requests).toBe(1);
    } finally {
      release();
    }
  });
}

test("a slow sandbox connects after hydration without moving the model", async ({ page }) => {
  await signIn(page, "preview_late");
  const editor = await create(page);
  await expect(page.locator("iframe")).toBeVisible();
  const release = await holdResources(page, "http://127.0.0.1:8788/frame.js", "script");
  await page.goto(editor.replace("/edit/", "/m/"), { waitUntil: "domcontentloaded" });
  const stage = page.locator(".local-preview");
  try {
    await expect(stage.getByRole("status")).toBeVisible();
    const before = await stage.boundingBox();
    release();
    await expect(page.frameLocator("iframe").getByRole("heading")).toHaveText("Hello from a model");
    await expect(stage.getByRole("status")).toHaveCount(0);
    expect(await stage.boundingBox()).toEqual(before);
    await expect(page.locator(".controls")).toHaveCount(0);
  } finally {
    release();
  }
});

test("the viewer keeps fallback fonts out of the first visible heading", async ({ page }) => {
  await signIn(page, "preview_fonts");
  const editor = await create(page);
  await expect(page.locator("iframe")).toBeVisible();
  const release = await holdResources(page, "http://127.0.0.1:8788/fonts/*", "font");
  try {
    await page.goto(editor.replace("/edit/", "/m/"));
    const heading = page.frameLocator("iframe").locator("h1");
    await expect(heading).toBeAttached();
    await expect(page.locator(".local-preview [role=status]")).toBeVisible();
    expect(await heading.evaluate(node => node.ownerDocument.fonts.status)).toBe("loading");
    await expect(page.locator("iframe")).toBeHidden();
    release();
    await expect(page.locator("iframe")).toBeVisible();
    expect(await heading.evaluate(node => node.ownerDocument.fonts.status)).toBe("loaded");
  } finally {
    release();
  }
});

test("the viewer reveals the map and controls together after a delayed draw", async ({ page }) => {
  await signIn(page, "preview_draw");
  const editor = await create(page, "swing");
  await expect(page.locator("iframe")).toBeVisible();
  const release = await holdResources(page, "**/data/objects/*.topojson", "fetch");
  try {
    await page.goto(editor.replace("/edit/", "/m/"));
    const frame = page.frameLocator("iframe");
    await expect(frame.getByText("Loading map…")).toBeAttached();
    await expect(page.locator(".local-preview [role=status]")).toBeVisible();
    await expect(page.locator("iframe")).toBeHidden();
    await expect(page.getByRole("slider")).toHaveCount(0);
    release();
    await expect(page.locator("iframe")).toBeVisible();
    await expect(page.getByRole("slider")).toBeVisible();
    await expect(frame.getByText("Loading map…")).toHaveCount(0);
    await expect(frame.getByText("23 Democratic")).toBeVisible();
  } finally {
    release();
  }
});

test("the viewer can reveal SVG while the hidden sandbox has no animation frames", async ({ page }) => {
  await signIn(page, "preview_throttled");
  const editor = await create(page, "swing");
  await expect(page.locator("iframe")).toBeVisible();
  await page.addInitScript(() => {
    if (window !== top) window.requestAnimationFrame = () => 0;
  });
  await page.goto(editor.replace("/edit/", "/m/") + "?lite");
  await expect(page.frameLocator("iframe").locator('path[data-level="state"]')).toHaveCount(51);
  // The three-second fallback must not be what reveals an already complete map.
  await expect(page.locator("iframe")).toBeVisible({ timeout: 1500 });
  await expect(page.getByRole("slider")).toBeVisible();
});

test("the visible SVG stays interactive until WebGL takes over the same view", async ({ page }) => {
  await signIn(page, "preview_upgrade");
  const editor = await create(page, "swing");
  await expect(page.frameLocator("iframe").locator("canvas")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const release = await holdResources(page, "**/DeckRenderer-*.js", "script");
  try {
    const upgrade = page.waitForRequest("**/DeckRenderer-*.js");
    await page.goto(editor.replace("/edit/", "/m/"));
    await upgrade;
    const frame = page.frameLocator("iframe");
    await expect(page.locator("iframe")).toBeVisible();
    await expect(frame.locator('path[data-level="state"]')).toHaveCount(51);
    await expect(frame.locator("canvas")).toHaveCount(0);
    await expect(page.locator(".local-preview [role=status]")).toHaveCount(0);
    await page.getByRole("slider").press("End");
    await expect(frame.getByText("36 Democratic")).toBeVisible();
    await page.getByRole("switch", { name: "State borders" }).click();
    const kansas = frame.locator('path[data-id="20"]');
    const width = (await kansas.boundingBox())!.width;
    await kansas.click();
    await expect.poll(async () => (await kansas.boundingBox())!.width).toBeGreaterThan(width * 2);
    release();
    const canvas = frame.locator("canvas");
    await expect(canvas).toBeVisible();
    await expect(kansas).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "State borders" })).not.toBeChecked();
    await expect(frame.getByText("36 Democratic")).toBeVisible();
    await canvas.hover();
    await expect(frame.getByRole("tooltip")).toHaveText("Kansas · D+3.0");
  } finally {
    release();
  }
});

test("unlisted viewers see only the published revision", async ({ page, browser }) => {
  await signIn(page, "preview_publisher");
  const editor = await create(page, "hello", undefined, "unlisted");
  const url = editor.replace("/edit/", "/m/");
  await page.goto(url);
  const api = "/api/v1/artifacts/" + url.split("/").pop();
  const reader = await browser.newPage();
  try {
    const denied = await reader.goto(editor);
    expect(denied?.status()).toBe(404);
    expect(await denied?.text()).not.toContain("Hello from a model");
    const response = await reader.goto(url);
    await expect(reader.getByRole("link", { name: "Edit code" })).toHaveCount(0);
    await expect(reader.getByText("Not published yet")).toBeVisible();
    expect(await response?.text()).not.toContain("Hello from a model");
    expect((await page.request.post(api + "/publish", { data: {} })).ok()).toBe(true);
    await page.goto(editor);
    await replaceCode(page, "export default () => <h1>New draft</h1>");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await page.reload();
    await expect(page.frameLocator("iframe").getByRole("heading")).toHaveText("New draft");
    const published = await reader.reload();
    await expect(reader.frameLocator("iframe").getByRole("heading")).toHaveText("Hello from a model");
    expect(await published?.text()).not.toContain("New draft");
    expect(published?.headers()["cache-control"]).toContain("no-store");

    await replaceCode(page, "const broken = ;");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    const failed = await page.request.post(api + "/publish", { data: {} });
    expect(failed.status()).toBe(400);
    expect(await failed.json()).toMatchObject({ error: { code: "compile_error" } });
    await reader.reload();
    await expect(reader.frameLocator("iframe").getByRole("heading")).toHaveText("Hello from a model");
  } finally {
    await reader.close();
  }
});

test("a broken saved model shows its compile diagnostic", async ({ page }) => {
  await signIn(page, "preview_error");
  const editor = await create(page, "custom", "const broken = ;");
  await page.goto(editor.replace("/edit/", "/m/"));
  await expect(page.getByRole("alert")).toContainText("model.tsx");
  await expect(page.locator("iframe")).toHaveCount(0);
});

async function replaceCode(page: Page, code: string) {
  const editor = page.locator(".cm-content");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(code);
}

test("preview survives a broken edit and saving with the keyboard persists the correction", async ({ page }) => {
  await signIn(page, "editor_author");
  await create(page);
  const heading = page.frameLocator("iframe:visible").getByRole("heading");
  await expect(heading).toHaveText("Hello from a model");
  await replaceCode(page, "const broken = ;");
  await expect(page.getByRole("alert")).toContainText("model.tsx");
  await expect(heading).toHaveText("Hello from a model");
  await replaceCode(page, "export default () => <h1>Corrected</h1>");
  await expect(heading).toHaveText("Corrected");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.reload();
  await expect(heading).toHaveText("Corrected");
  await expect(page.locator(".cm-content")).toContainText("Corrected");
});

test("an edit made while a draft saves stays unsaved", async ({ page }) => {
  await signIn(page, "editor_typing");
  await create(page, "blank");
  await replaceCode(page, "export default () => <h1>First</h1>");
  await page.route("**/api/v1/artifacts/*/files", async route => {
    await replaceCode(page, "export default () => <h1>Second</h1>");
    await route.continue();
  }, { times: 1 });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cm-content")).toContainText("Second");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.reload();
  await expect(page.frameLocator("iframe").getByRole("heading")).toHaveText("Second");
});

test("a failed save leaves the current code available to retry", async ({ page }) => {
  await signIn(page, "editor_retry");
  await create(page);
  await replaceCode(page, "export default () => <h1>Try again</h1>");
  await page.route("**/api/v1/artifacts/*/files", route => route.fulfill({
    status: 503, json: { error: { message: "Storage unavailable" } },
  }), { times: 1 });
  const save = page.getByRole("button", { name: "Save draft" });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("Storage unavailable");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("Try again");
  await save.click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("main navigation and creation fit on a phone and reset after cancellation", async ({ page }) => {
  const name = "mobile_" + Date.now();
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, name);
  const main = page.getByRole("navigation", { name: "Main" });
  await expect(main.getByRole("link")).toHaveText(["Artifacts", "Notebooks", "Datasets", "Files", "Components", "Docs"]);
  expect(await main.evaluate(nav => nav.scrollWidth - nav.clientWidth)).toBe(0);
  await main.getByText("Notebooks").click();
  await expect(page.getByRole("button", { name: "Try county clustering" })).toBeVisible();
  await main.getByText("Datasets").click();
  await expect(main.getByText("Datasets")).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Your datasets" }).click();
  await expect(page.getByRole("heading", { name: "Your datasets" })).toBeVisible();
  await page.getByRole("link", { name: "Public datasets" }).click();
  await expect(page.getByRole("heading", { name: "Public datasets", exact: true })).toBeVisible();
  await main.getByText("Artifacts").click();
  await expect(main.getByText("Artifacts")).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Title")).toHaveCount(0);
  const open = page.getByRole("button", { name: "New artifact" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "New artifact" });
  await dialog.getByLabel("Title").fill("Discard me");
  await dialog.getByLabel("Description").fill("Optional text");
  await dialog.getByLabel("Start from").selectOption("custom");
  expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await expect(dialog.getByLabel("Title")).toHaveValue("");
  await expect(dialog.getByLabel("Description")).toHaveValue("");
  await expect(dialog.getByLabel("Visibility")).toHaveValue("private");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name }).click();
  await page.getByRole("link", { name: "Markets" }).click();
  await expect(page.getByRole("heading", { name: "Market prices" })).toBeVisible();
  await page.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New artifact" })).toHaveCount(0);
});

test("personal and public artifacts share a page without exposing drafts or unlisted models", async ({ page, browser, baseURL }) => {
  const suffix = Date.now();
  await signIn(page, "gallery_" + suffix);
  const titles = ["Published", "Private", "Unlisted", "Unpublished", "Private draft"].map(name => name + " " + suffix);
  const ids: string[] = [];
  for (const [i, visibility] of ["public", "private", "unlisted", "public", "private"].entries()) {
    const created = await page.request.post("/api/v1/artifacts", {
      data: { title: titles[i], visibility, files: { "model.tsx": "export default () => null" } },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    ids.push(id);
    if (i < 3) expect((await page.request.post(`/api/v1/artifacts/${id}/publish`, { data: {} })).ok()).toBe(true);
  }
  await page.goto("/");
  const mine = page.getByRole("region", { name: "Your artifacts" });
  const all = page.getByRole("region", { name: "All artifacts" });
  await expect(mine.getByRole("article")).toHaveCount(4);
  await expect(mine.getByText("Draft", { exact: true })).toHaveCount(2);
  await expect(mine.getByText("Published", { exact: true })).toHaveCount(2);
  await expect(all.getByRole("link", { name: titles[0], exact: true })).toBeVisible();
  for (const title of titles.slice(1)) await expect(all.getByText(title)).toHaveCount(0);
  const previews = page.locator('link[rel="prefetch"][href^="/m/"]');
  await expect(previews).toHaveCount(0);
  await mine.getByRole("link", { name: titles[4], exact: true }).focus();
  await all.getByRole("link", { name: titles[0], exact: true }).hover();
  await expect(previews).toHaveCount(1);
  await expect(previews).toHaveAttribute("href", `/m/published-${suffix}-${ids[0]}.data`);
  const cardTitles = mine.getByRole("article").getByRole("heading");
  const first = await cardTitles.allTextContents();
  await mine.getByRole("link", { name: /Next/ }).click();
  await expect(mine.getByRole("article")).toHaveCount(1);
  expect(first.concat(await cardTitles.allTextContents()).sort()).toEqual([...titles].sort());
  await expect(all.getByRole("link", { name: titles[0], exact: true })).toBeVisible();

  const visitor = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  try {
    const response = await visitor.goto("/");
    const html = await response!.text();
    await expect(visitor.getByRole("heading", { name: "All artifacts" })).toBeVisible();
    await expect(visitor.getByRole("region", { name: "Your artifacts" })).toHaveCount(0);
    await expect(visitor.getByRole("link", { name: titles[0], exact: true })).toHaveAttribute("href", `/m/published-${suffix}-${ids[0]}`);
    for (const value of [...titles.slice(1), ...ids.slice(1)]) expect(html).not.toContain(value);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  } finally {
    await visitor.close();
  }

  await page.context().clearCookies();
  await signIn(page, "reader_" + suffix);
  await expect(mine.getByRole("article")).toHaveCount(0);
  await expect(all.getByText(titles[0])).toBeVisible();
  await expect(all.getByRole("button", { name: "Settings" })).toHaveCount(0);
  await expect(all.getByRole("link", { name: /Edit code/ })).toHaveCount(0);
  for (const title of titles.slice(1)) await expect(page.getByText(title)).toHaveCount(0);
});

test("both galleries reserve two lines and reveal the owner's actions without moving the card", async ({ page, browser, baseURL }) => {
  const user = "cards_" + Date.now();
  await signIn(page, user);
  const title = "Test " + Date.now();
  const description = "First line\nSecond line\nMore detail";
  await page.getByRole("button", { name: "New artifact" }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Description").fill(description);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/edit/*");
  const editor = page.url();
  const api = "/api/v1/artifacts/" + editor.split("/").pop();
  expect((await page.request.post(api + "/publish", { data: { visibility: "public" } })).ok()).toBe(true);
  await page.goto("/");
  const cards = page.getByRole("article").filter({ hasText: title });
  await expect(cards).toHaveCount(2);
  const sizes = await cards.evaluateAll(nodes => nodes.map(node => {
    const text = node.querySelector("p")!;
    const lines = text.clientHeight / parseFloat(getComputedStyle(text).lineHeight);
    return { width: node.clientWidth, height: node.clientHeight, lines, text: text.textContent };
  }));
  expect(sizes[0]).toEqual(sizes[1]);
  expect(sizes[0].lines).toBeCloseTo(2, 1);
  expect(sizes[0].text).toBe(description);
  const mine = cards.first();
  const tools = mine.locator(".card-tools");
  await page.mouse.move(0, 0);
  await expect(tools).toHaveCSS("opacity", "0");
  const before = await mine.boundingBox();
  await mine.hover();
  await expect(tools).toHaveCSS("opacity", "1");
  await expect(mine.getByText("View", { exact: true })).toHaveCount(0);
  expect(await mine.boundingBox()).toEqual(before);
  await page.mouse.move(0, 0);
  await mine.getByRole("link", { name: title, exact: true }).focus();
  await expect(tools).toHaveCSS("opacity", "1");
  await page.keyboard.press("Tab");
  await expect(mine.getByRole("button", { name: "Star " + title })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(mine.getByRole("link", { name: /Edit code/ })).toBeFocused();
  await cards.last().hover();
  await cards.last().getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("dialog").getByLabel("Description")).toHaveValue(description);

  const touch = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 375, height: 812 } });
  try {
    await signIn(touch, user);
    const card = touch.getByRole("region", { name: "Your artifacts" }).getByRole("article");
    await card.getByRole("button", { name: /Show actions/ }).tap();
    await expect(card.locator(".card-tools")).toHaveCSS("opacity", "1");
    await card.getByRole("link", { name: /Edit code/ }).tap();
    await expect(touch).toHaveURL(editor);
  } finally {
    await touch.close();
  }
});

test("stars sync between galleries, stay private and follow publication access", async ({ page, browser, baseURL }) => {
  const stamp = Date.now();
  const shared = "Shared " + stamp;
  const draft = "Draft " + stamp;
  await signIn(page, "star_owner_" + stamp);
  async function createCard(title: string) {
    const res = await page.request.post("/api/v1/artifacts", {
      data: { title, files: { "model.tsx": "export default () => null" } },
    });
    expect(res.status()).toBe(201);
    return (await res.json()).id;
  }
  const id = await createCard(shared);
  const publish = "/api/v1/artifacts/" + id + "/publish";
  expect((await page.request.post(publish, { data: { visibility: "public" } })).ok()).toBe(true);
  await createCard(draft);
  await page.goto("/");
  const mine = page.getByRole("region", { name: "Your artifacts" });
  const all = page.getByRole("region", { name: "All artifacts" });
  const saved = page.getByRole("region", { name: "Starred artifacts" });
  const button = { name: "Star " + shared, exact: true };
  const first = mine.getByRole("article").first().getByRole("heading");
  await expect(first).toHaveText(draft);
  const sharedStar = all.getByRole("button", button);
  const position = await sharedStar.boundingBox();
  await page.evaluate(() => {
    document.addEventListener("animationstart", event => {
      const target = event.target;
      const star = target instanceof Element && target.closest<HTMLButtonElement>(".card-star");
      if (star) star.dataset.animations = [star.dataset.animations, event.animationName].join(" ");
    });
  });
  await sharedStar.click();
  await expect(mine.getByRole("button", button)).toHaveAttribute("aria-pressed", "true");
  await expect(mine.getByRole("button", button)).toBeEnabled();
  await expect(sharedStar).toHaveAttribute("data-animations", /star-sparks/);
  await expect(mine.getByRole("button", button)).not.toHaveAttribute("data-animations", /star-pop/);
  await expect(first).toHaveText(draft);
  expect(await sharedStar.boundingBox()).toEqual(position);
  await sharedStar.click();
  await expect(sharedStar).toHaveAttribute("data-animations", /star-release/);
  await expect(sharedStar).toHaveAttribute("aria-pressed", "false");
  await expect(sharedStar).toBeEnabled();
  await expect(first).toHaveText(draft);
  await sharedStar.click();
  await expect(sharedStar).toHaveAttribute("aria-pressed", "true");
  await expect(sharedStar).toBeEnabled();
  await page.getByRole("link", { name: "Datasets", exact: true }).click();
  await expect(page).toHaveURL(/\/datasets$/);
  await page.getByRole("link", { name: "Artifacts", exact: true }).click();
  await expect(first).toHaveText(shared);
  const starDraft = mine.getByRole("button", { name: "Star " + draft });
  await starDraft.click();
  await expect(starDraft).toHaveAttribute("aria-pressed", "true");
  await expect(starDraft).toBeEnabled();
  await expect(first).toHaveText(shared);
  await page.reload();
  await expect(first).toHaveText(draft);
  await expect(starDraft).toHaveAttribute("aria-pressed", "true");
  const filter = page.getByRole("navigation", { name: "Filter artifacts" });
  const showAll = filter.getByRole("link", { name: "All", exact: true });
  const showStarred = filter.getByRole("link", { name: "Starred" });
  await expect(showAll).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => window.scrollTo(0, 180));
  const filterPosition = await filter.boundingBox();
  await showStarred.click();
  await expect(showStarred).toHaveAttribute("aria-current", "page");
  await expect(saved.getByRole("article")).toHaveCount(2);
  expect(await filter.boundingBox()).toEqual(filterPosition);
  await saved.getByRole("button", button).click();
  await expect(mine.getByRole("button", button)).toHaveAttribute("aria-pressed", "false");
  await expect(saved.getByRole("button", button)).toBeEnabled();
  await expect(saved.getByRole("article")).toHaveCount(2);
  await page.reload();
  await expect(saved.getByRole("article")).toHaveCount(1);
  const beforeAll = await filter.boundingBox();
  await showAll.click();
  await expect(all.getByRole("button", button)).toHaveAttribute("aria-pressed", "false");
  expect(await filter.boundingBox()).toEqual(beforeAll);

  const reader = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 375, height: 812 } });
  try {
    await reader.goto("/");
    await expect(reader.getByRole("button", button)).toHaveCount(0);
    await signIn(reader, "star_reader_" + stamp);
    const toggle = reader.getByRole("button", button);
    await reader.emulateMedia({ reducedMotion: "reduce" });
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toBeEnabled();
    await expect(toggle.locator("svg")).toHaveCSS("animation-name", "none");
    expect(await toggle.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    const mobileFilter = reader.getByRole("navigation", { name: "Filter artifacts" });
    const mobilePosition = await mobileFilter.boundingBox();
    await mobileFilter.getByRole("link", { name: "Starred" }).tap();
    await expect(reader.getByRole("region", { name: "Starred artifacts" }).getByRole("article")).toHaveCount(1);
    expect(await mobileFilter.boundingBox()).toEqual(mobilePosition);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(reader.getByText(draft)).toHaveCount(0);
    expect((await page.request.post(publish, { data: { visibility: "private" } })).ok()).toBe(true);
    const response = await reader.reload();
    expect(await response!.text()).not.toContain(shared);
    await expect(reader.getByText("Select the star on any card to save it here.")).toBeVisible();
  } finally {
    await reader.close();
  }
});

test("the viewer favicon follows avatar changes and falls back to the Models mark", async ({ page }) => {
  await signIn(page, "favicon_" + Date.now());
  const editor = await create(page);
  const publish = "/api/v1/artifacts/" + editor.split("/").pop() + "/publish";
  const favicon = page.locator('head link[rel="icon"]');
  await expect(favicon).toHaveAttribute("href", "/favicon.svg");
  const logo = await page.request.get("/favicon.svg");
  expect(logo.headers()["content-type"]).toContain("image/svg+xml");

  const icon = { state: "TX", face: "Happy", color: "honey", hat: "Cowboy" };
  expect((await page.request.post(publish, { data: { icon } })).ok()).toBe(true);
  await page.goto("/");
  await page.getByRole("region", { name: "Your artifacts" }).getByRole("link", { name: "Browser test", exact: true }).click();
  await expect(favicon).toHaveAttribute("href", "/avatars/TX/honey/Happy/Cowboy/tab.svg");
  const avatar = page.locator(".chrome img.state-avatar");
  await expect(avatar).toHaveAttribute("alt", "TX · Happy · honey · Cowboy");
  const border = async (url: string) => page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const svg = new DOMParser().parseFromString(await (await fetch(src)).text(), "image/svg+xml");
    return Number(svg.querySelector("path")?.getAttribute("stroke-width"));
  }, url);
  const headerBorder = await border((await avatar.getAttribute("src"))!);
  expect(headerBorder).toBeGreaterThan(0);
  expect(await border((await favicon.getAttribute("href"))!)).toBeGreaterThan(headerBorder);
  expect((await page.request.get("/avatars/TX/unknown/Happy/Cowboy/tab.svg")).status()).toBe(400);

  expect((await page.request.post(publish, { data: { icon: { ...icon, face: "Wink" } } })).ok()).toBe(true);
  await page.reload();
  await expect(favicon).toHaveAttribute("href", "/avatars/TX/honey/Wink/Cowboy/tab.svg");
  expect((await page.request.post(publish, { data: { icon: null } })).ok()).toBe(true);
  await page.reload();
  await expect(favicon).toHaveAttribute("href", "/favicon.svg");
});

test("publish a captured map and avatar, then change its card without releasing new code", async ({ page, browser, baseURL }) => {
  const suffix = Date.now();
  const user = "publish_" + suffix;
  const title = "State swing " + suffix;
  await signIn(page, user);
  const editor = await create(page, "swing");
  const reader = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    const preview = page.frameLocator("iframe");
    await expect(preview.getByText("23 Democratic")).toBeVisible();
    await expect(preview.locator("canvas")).toBeVisible();
    const panel = page.getByRole("dialog");
    const button = (name: string) => panel.getByRole("button", { name, exact: true });
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await panel.getByLabel("Name", { exact: true }).fill(title);
    await panel.getByLabel("Description").fill("A synthetic test map.");
    await panel.getByLabel("Visibility").selectOption("public");
    await panel.getByLabel("State", { exact: true }).selectOption("WA");
    await expect(panel.getByLabel("State", { exact: true })).toHaveValue("WA");
    await button("iris").click();
    await button("Side-eye").click();
    await button("Beanie").click();
    await expect(panel.getByRole("button", { name: /^(Mouth|Arms|Props|Shoes)$/ })).toHaveCount(0);
    await button("Capture thumbnail").click();
    await expect(button("Retake")).toBeVisible();
    await panel.getByLabel("Zoom").press("ArrowRight");
    await button("Publish").click();
    await expect(button("Copy link")).toBeVisible();
    const path = `/m/state-swing-${suffix}-${editor.split("/").pop()}`;
    await expect(panel.getByRole("link", { name: /Open artifact/ })).toHaveAttribute("href", path);
    await button("Done").click();
    await expect(page.getByRole("link", { name: /View published/ })).toHaveAttribute("href", path);

    await reader.goto("/");
    const card = reader.getByRole("article").filter({ hasText: title });
    await expect(card.getByText(user)).toBeVisible();
    await expect(card.getByText("A synthetic test map.")).toBeVisible();
    await expect(card.getByRole("img", { name: "WA · Side-eye · iris · Beanie" })).toBeVisible();
    const image = card.locator("img");
    const src = await image.evaluate((node: HTMLImageElement) => node.src);
    // A DOM-only screenshot can look successful while missing the WebGL layer.
    const pixels = await image.evaluate(async (node: HTMLImageElement) => {
      await node.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 450;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(node, 0, 0);
      const { data } = ctx.getImageData(0, 0, 800, 450);
      let red = 0, blue = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] - data[i + 2] > 60) red++;
        if (data[i + 2] - data[i] > 60) blue++;
      }
      return { red, blue };
    });
    expect(pixels.red).toBeGreaterThan(5000);
    expect(pixels.blue).toBeGreaterThan(5000);
    await card.getByRole("link", { name: title }).click();
    const favicon = await reader.locator('head link[rel="icon"]').getAttribute("href");
    expect(favicon).toBe("/avatars/WA/iris/Side-eye/Beanie/tab.svg");
    const svg = await reader.request.get(favicon!);
    expect(svg.headers()["content-type"]).toContain("image/svg+xml");
    expect(await svg.text()).toContain("WA · Side-eye · iris · Beanie");
    const html = await (await reader.request.get(path)).text();
    expect(html).not.toMatch(/<svg|data:image\/svg/);
    expect(html).toContain("POST " + baseURL + "/api/v1/models/");
    await expect(reader.locator('meta[property="og:image"]')).toHaveAttribute("content", src);
    await expect(reader.locator('meta[name="description"]')).toHaveAttribute("content", "A synthetic test map.");

    await replaceCode(page, "export default () => <h1>Unpublished changes</h1>");
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    const api = "/api/v1/artifacts/" + editor.split("/").pop();
    const { artifact: before } = await (await page.request.get(api)).json();
    await page.goto("/");
    await page.setViewportSize({ width: 375, height: 812 });
    const ownerCard = page.getByRole("region", { name: "Your artifacts" }).getByRole("article");
    await ownerCard.hover();
    await ownerCard.getByRole("button", { name: "Settings" }).click();
    await expect(panel.getByLabel("Version")).toHaveValue(before.publishedHash);
    await expect(button("Side-eye")).toHaveAttribute("aria-pressed", "true");
    await expect(button("Beanie")).toHaveAttribute("aria-pressed", "true");
    await button("No hat").click();
    await expect(button("Side-eye")).toHaveAttribute("aria-pressed", "true");
    await button("Worried").click();
    await expect(button("No hat")).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("img", { name: "WA · Worried · iris" }).first()).toBeVisible();
    expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
    await panel.getByLabel("Visibility").selectOption("private");
    await panel.getByLabel("State avatar").uncheck();
    await button("Remove").click();
    await button("Update publication").click();
    await expect(button("Done")).toBeVisible();
    await expect(button("Copy link")).toHaveCount(0);
    await button("Done").click();
    await expect(ownerCard.getByText("Published", { exact: true })).toBeVisible();
    await expect(ownerCard.getByText("New draft")).toBeVisible();
    await expect(page.getByRole("region", { name: "All artifacts" }).getByText(title)).toHaveCount(0);
    expect((await reader.request.get(src)).status()).toBe(404);
    const { artifact: after } = await (await page.request.get(api)).json();
    expect(after.publishedHash).toBe(before.publishedHash);
    expect(after.draftHash).not.toBe(after.publishedHash);
    expect(after.presentation).toEqual({ description: "A synthetic test map." });

    await ownerCard.hover();
    await ownerCard.getByRole("button", { name: "Settings" }).click();
    await panel.getByLabel("Version").selectOption(after.draftHash);
    await button("Publish").click();
    await button("Done").click();
    await expect(page.getByText("New draft")).toHaveCount(0);
    const { artifact } = await (await page.request.get(api)).json();
    expect(artifact.publishedHash).toBe(after.draftHash);
  } finally {
    await reader.close();
  }
});

test("upload a cover from the dashboard, cancel, and retry a failed publication", async ({ page }) => {
  await signIn(page, "cover_" + Date.now());
  await create(page);
  await page.goto("/");
  const card = page.getByRole("region", { name: "Your artifacts" }).getByRole("article");
  const open = card.getByRole("button", { name: "Publish" });
  const panel = page.getByRole("dialog");
  const upload = panel.getByLabel("Thumbnail file");
  const image = { name: "cover.png", mimeType: "image/png", buffer: await card.screenshot() };
  await card.hover();
  await open.click();
  await panel.getByLabel("Name", { exact: true }).fill("Cancelled");
  await upload.setInputFiles(image);
  await expect(panel.getByLabel("Zoom")).toBeVisible();
  await page.keyboard.press("Escape");
  await card.hover();
  await open.click();
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("Browser test");
  await expect(panel.locator("img")).toHaveCount(0);
  await upload.setInputFiles(image);
  await panel.getByLabel("Zoom").press("ArrowRight");
  await page.route("**/api/v1/artifacts/*/publish", route => route.fulfill({
    status: 503, json: { error: { message: "Storage unavailable" } },
  }), { times: 1 });
  const publish = panel.getByRole("button", { name: "Publish", exact: true });
  await publish.click();
  await expect(panel.getByRole("alert")).toHaveText("Storage unavailable");
  await expect(panel.getByLabel("Zoom")).toHaveValue("1.01");
  await publish.click();
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(card.locator("img")).toHaveAttribute("src", /\/thumbnail\//);
});

test("lite saved artifacts render and focus without loading WebGL", async ({ page }) => {
  await signIn(page, "lite_viewer");
  const editor = await create(page, "swing");
  await expect(page.frameLocator("iframe").locator("canvas")).toBeVisible();
  const gpu: string[] = [];
  page.on("request", request => {
    if (/\/(DeckRenderer|webgl)-/.test(request.url())) gpu.push(request.url());
  });
  const viewer = editor.replace("/edit/", "/m/");
  await page.goto(viewer + "?other=1&lite");
  await expect(page.locator("iframe")).toHaveAttribute("src", "http://127.0.0.1:8788/frame#lite");
  const frame = page.frameLocator("iframe");
  const kansas = frame.locator('path[data-id="20"]');
  await expect(frame.locator('path[data-level="state"]')).toHaveCount(51);
  await expect(frame.locator("canvas")).toHaveCount(0);
  await page.getByRole("slider").press("End");
  await expect(frame.getByText("36 Democratic")).toBeVisible();
  await kansas.hover();
  await expect(frame.getByRole("tooltip")).toHaveText("Kansas · D+3.0");
  const borders = frame.locator('path[vector-effect="non-scaling-stroke"]');
  await expect(borders).toHaveCount(1);
  await page.getByRole("switch", { name: "State borders" }).click();
  await expect(borders).toHaveCount(0);
  // Focus a coastal state so a real click over water can reset the camera.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const texas = frame.locator('path[data-id="48"]');
  const initial = (await texas.boundingBox())!.width;
  await texas.click();
  await expect.poll(async () => (await texas.boundingBox())!.width).toBeGreaterThan(initial * 2);
  const box = (await texas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.82, box.y + box.height * 0.92);
  await expect.poll(async () => (await texas.boundingBox())!.width).toBeCloseTo(initial, 0);
  await page.getByRole("link", { name: "Edit code" }).click();
  await expect(page).toHaveURL(editor + "?lite");
  await expect(kansas).toBeVisible();
  await expect(page.getByRole("link", { name: /View saved/ })).toHaveAttribute("href", `/m/browser-test-${editor.split("/").pop()}?lite`);
  expect(gpu).toEqual([]);
});

test("upload and attach a private file without listing or sharing it", async ({ page, browser }) => {
  await signIn(page, "library_" + Date.now());
  await page.getByRole("link", { name: "Files", exact: true }).click();
  const file = page.getByLabel("File", { exact: true });
  const upload = page.getByRole("button", { name: "Upload privately" });
  const name = "counties-" + Date.now() + ".csv";
  const buffer = Buffer.from('id,label\n01001,"Example, County"');
  await file.setInputFiles({ name, buffer, mimeType: "text/csv" });
  await upload.click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText(buffer.length + " B of 100 MiB used")).toBeVisible();
  await page.getByText("Preview rows").click();
  await expect(page.getByRole("cell", { name: "01001" })).toBeVisible();
  const path = (await page.getByRole("link", { name: "Download" }).getAttribute("href"))!;
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    expect((await visitor.request.get(path)).status()).toBe(404);
    await visitor.goto("/datasets");
    await expect(visitor.getByText(name)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await page.getByRole("button", { name: "Use in new notebook" }).click();
    await page.waitForURL("**/notebook/*");
    const result = await page.request.get("/api/v1/notebooks/" + page.url().split("/").pop());
    const { files, entry } = await result.json();
    expect(files[entry]).toContain('ref="files/' + path.split("/").pop() + '@1"');
    await visitor.goto("/files");
    await expect(visitor.getByText(name)).toHaveCount(0);
    await expect(visitor.getByText(/Sign in to upload/)).toBeVisible();
    expect((await visitor.request.get(path)).status()).toBe(404);
    await page.goto("/files");
    page.on("dialog", dialog => void dialog.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("0 B of 100 MiB used")).toBeVisible();
    await expect(page.getByText("No files yet")).toBeVisible();
  } finally { await visitor.close(); }
});

test("personal table templates keep each viewer's data separate and public files can be reused", async ({ page, browser }) => {
  const reader = await browser.newPage();
  const stamp = Date.now();
  const put = async (p: Page, name: string, csv: string) => {
    const response = await p.request.post("/api/v1/datasets?name=" + name, { data: csv });
    expect(response.status()).toBe(201);
    return (await response.json()).id as string;
  };
  await signIn(page, "owner_" + stamp);
  await signIn(reader, "reader_" + stamp);
  const id = await put(page, "example-" + stamp + ".csv", "id,name\n01,Owners data");
  const other = await put(reader, "local.json", '[{"name":"Readers data"}]');
  try {
    await page.goto("/files");
    await page.getByRole("button", { name: "Use in new model" }).click();
    await expect(page).toHaveURL(/\/edit\/[^/]+$/);
    const model = page.url().split("/").pop();
    const frame = page.frameLocator("iframe:visible");
    await expect(frame.getByText(/choose a dataset/)).toBeVisible();
    await expect(page.locator(".cm-content")).not.toContainText(id);
    page.on("dialog", d => void d.accept());
    await page.getByLabel("My input").selectOption(id);
    await expect(frame.getByText("Owners data")).toBeVisible();
    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByText("Live", { exact: true })).toBeVisible();
    await expect(frame.getByText("Owners data")).toBeVisible();
    await page.getByLabel("My input").selectOption("");
    await expect(frame.getByText(/choose a dataset/)).toBeVisible();
    expect((await page.request.post("/api/v1/artifacts/" + model + "/publish", { data: { visibility: "unlisted" } })).ok()).toBe(true);
    await reader.goto("/m/" + model);
    const view = reader.frameLocator("iframe:visible");
    await expect(view.getByText(/choose a dataset/)).toBeVisible();
    await expect(reader.locator('option[value="' + id + '"]')).toHaveCount(0);
    reader.on("dialog", d => void d.accept());
    await reader.getByLabel("My input").selectOption(other);
    await expect(view.getByText("Readers data")).toBeVisible();
    await reader.reload();
    await expect(view.getByText(/choose a dataset/)).toBeVisible();

    const listing = async () => (await page.request.get("/datasets.md")).text();
    expect(await listing()).not.toContain(id);
    const api = "/api/v1/datasets/" + id;
    expect((await page.request.patch(api, { data: { status: "public" } })).ok()).toBe(true);
    const published = await listing();
    expect(published).not.toContain(api);
    expect(published).not.toContain("Owners data");
    await reader.goto("/datasets?view=public");
    await expect(reader.locator("article").filter({ hasText: "example-" + stamp })).toHaveCount(0);
    // Legacy public file links still work and recheck visibility.
    const template = await reader.request.post("/?index", { form: { intent: "table", id }, maxRedirects: 0 });
    await reader.goto(template.headers().location!);
    await expect(view.getByText("Owners data")).toBeVisible();
    await page.request.patch(api, { data: { status: "private" } });
    await reader.reload();
    await expect(reader.getByRole("alert")).toContainText(/dataset|fetch/i);
  } finally {
    await page.request.delete("/api/v1/datasets/" + id);
    await reader.request.delete("/api/v1/datasets/" + other);
    await reader.close();
  }
});

test("enforce actual file and account byte limits and reclaim deleted space", async ({ page }) => {
  await signIn(page, "limits_" + Date.now());
  const api = "/api/v1/datasets";
  const put = (data: Buffer | string) => page.request.post(api + "?name=limit.csv", { data });
  const file = Buffer.alloc(10 * 1024 * 1024, "0");
  file.write("value\n");
  const saved = new Set<string>();
  try {
    expect((await put(Buffer.concat([file, Buffer.from("1")]))).status()).toBe(413);
    for (let i = 0; i < 10; i++) {
      const res = await put(file);
      expect(res.status()).toBe(201);
      const item = await res.json();
      expect(item.bytes).toBe(file.length);
      saved.add(item.id);
    }
    expect((await put("x\n1")).status()).toBe(413);
    await page.goto("/files");
    await expect(page.getByText("100 MiB of 100 MiB used")).toBeVisible();
    const [first] = saved;
    expect((await page.request.delete(api + "/" + first)).status()).toBe(204);
    saved.delete(first);
    const res = await put("x\n1");
    expect(res.status()).toBe(201);
    saved.add((await res.json()).id);
  } finally {
    for (const id of saved) await page.request.delete(api + "/" + id);
  }
});

test("state map joins personal and public files by ID and updates without another file read", async ({ page }) => {
  await signIn(page, "state_map_" + Date.now());
  page.on("dialog", d => void d.accept());
  const files: string[] = [];
  const add = async (name: string, data: string) => {
    const response = await page.request.post("/api/v1/datasets?name=" + name, { data });
    expect(response.status()).toBe(201);
    const { id } = await response.json();
    files.push(id);
    return id;
  };
  const openMap = async (name: string) => {
    await page.goto("/files");
    const card = page.getByRole("article").filter({ hasText: name });
    await card.getByRole("button", { name: "Map by state" }).click();
    await page.waitForURL("**/edit/*");
    await page.goto(page.url().replace("/edit/", "/m/") + "?lite");
  };
  const frame = page.frameLocator("iframe:visible");
  const state = (id: string) => frame.locator('path[data-id="' + id + '"]');
  const colors = async () => {
    await expect(state("20")).toBeVisible();
    return frame.locator("path[data-level=state]").evaluateAll(nodes => nodes.map(n => n.getAttribute("fill")));
  };
  const reads: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/api/v1/inputs/")) reads.push(request.url());
  });

  try {
    const personal = await add("personal.csv", "state,value,other\n20,0,1\nAL,4,0\nTX,,\nZZ,9,\nCA,3,\n06,2,");
    await openMap("personal.csv");
    await expect(frame.getByText(/choose a dataset/)).toBeVisible();
    await page.getByLabel("My input").selectOption(personal);
    await frame.getByText("2 mapped · 49 missing · 1 unmatched").click();
    await expect(frame.getByText(/Duplicates skipped/)).toContainText("California");
    await expect(frame.getByText(/Unmatched IDs/)).toContainText("ZZ");
    const initial = await colors();
    await state("20").hover();
    await expect(frame.getByRole("tooltip")).toHaveText("Kansas · 0");
    const high = (await state("01").getAttribute("fill"))!;
    const low = (await state("20").getAttribute("fill"))!;
    const missing = await state("48").getAttribute("fill");
    expect(new Set([high, low, missing]).size).toBe(3);
    await expect(state("06")).toHaveAttribute("fill", missing!);
    await page.getByRole("slider").press("End");
    await expect(state("20")).toHaveAttribute("fill", high);
    await page.getByRole("slider").press("Home");
    await frame.getByRole("combobox", { name: "Value", exact: true }).selectOption("other");
    await expect(state("01")).toHaveAttribute("fill", low);
    expect(reads).toHaveLength(1);

    const shared = await add("shared.json", JSON.stringify([
      { code: "tx", label: "Texas", sales: null }, { code: 1, label: "Alabama", sales: 4 },
      { code: "ks", label: "Kansas", sales: 0 },
    ]));
    expect((await page.request.patch("/api/v1/datasets/" + shared, { data: { status: "public" } })).ok()).toBe(true);
    await openMap("shared.json");
    await expect(page.getByLabel("My input")).toHaveCount(0);
    expect(await colors()).toEqual(initial);
    await frame.getByRole("combobox", { name: "State ID", exact: true }).selectOption("label");
    await expect(frame.getByText(/No states matched/)).toBeVisible();
  } finally {
    for (const id of files) await page.request.delete("/api/v1/datasets/" + id);
  }
});

test("a published model blends a public table with new quotes without overwriting manual weights", async ({ page, browser }) => {
  await signIn(page, "weight_" + Date.now());
  const data = await page.request.post("/api/v1/datasets?name=projections.csv", {
    data: "state,outcome,otherwise\nAL,100,0\nKS,0,100",
  });
  const { id } = await data.json();
  const file = "/api/v1/datasets/" + id;
  const token = "12345678901234567890123456789";
  const reader = await browser.newPage();
  try {
    expect((await page.request.patch(file, { data: { status: "public" } })).ok()).toBe(true);
    await page.goto("/files");
    await page.getByRole("link", { name: "Blend with Polymarket" }).click();
    await page.getByLabel("Outcome token ID", { exact: true }).fill(token);
    await page.getByLabel("Input name").fill("forecast");
    // Intercept only the host quote endpoint. Publication and file reads use real local bindings.
    let ask = 0.5;
    await page.route("**/api/v1/markets/input", async route => {
      expect(route.request().postDataJSON()).toEqual({ polymarket: token });
      await route.fulfill({ json: [{ provider: "polymarket", id: token, bid: 0.3, ask, checkedAt: Date.now(), unavailable: false }] });
    });
    await page.getByRole("button", { name: "Create private model" }).click();
    await page.waitForURL("**/edit/*");
    const model = page.url().split("/").pop();
    const frame = page.frameLocator("iframe:visible");
    await expect(frame.getByText("Outcome weight · 40%")).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("// @market forecast polymarket " + token);
    const publish = await page.request.post("/api/v1/artifacts/" + model + "/publish", { data: { visibility: "unlisted" } });
    expect(publish.ok()).toBe(true);
    const viewer = "/m/" + model + "?lite";
    await page.clock.install();
    await page.goto(viewer);
    await expect(frame.getByText("Outcome weight · 40%")).toBeVisible();
    const alabama = frame.locator('path[data-id="01"]');
    await expect(alabama).toBeVisible();
    const low = await alabama.getAttribute("fill");
    await frame.getByRole("slider", { name: "Outcome weight" }).press("End");
    await expect(frame.getByText("Outcome weight · 100%")).toBeVisible();
    await expect(alabama).not.toHaveAttribute("fill", low!);
    ask = 0.9;
    await page.clock.fastForward(61_000);
    await expect(frame.getByText(/Midpoint 60%/)).toBeVisible();
    await expect(frame.getByText("Outcome weight · 100%")).toBeVisible();
    await frame.getByRole("button", { name: "Follow market" }).click();
    await expect(frame.getByText("Outcome weight · 60%")).toBeVisible();
    await reader.goto(viewer);
    const anonymous = reader.frameLocator("iframe:visible");
    await expect(anonymous.getByText(/Sign in to use live prices/)).toBeVisible();
    await expect(anonymous.getByText("Outcome weight · 50%")).toBeVisible();
  } finally {
    await reader.close();
    await page.request.delete(file);
  }
});

test("the county starter opens in the editor and saved viewer with historical comparisons", async ({ page }) => {
  await signIn(page, "preview_counties");
  const editor = await create(page, "counties");
  const frame = page.frameLocator("iframe:visible");
  await expect(frame.getByRole("region", { name: "County margin 2024" })).toBeVisible();
  await page.goto(editor.replace("/edit/", "/m/"));
  await expect(frame.locator("canvas")).toBeVisible();
  await page.getByRole("combobox", { name: "Election or swing" }).click();
  await page.getByRole("option", { name: "2020 → 2024" }).click();
  await expect(frame.getByRole("region", { name: "County swing 2020 → 2024" })).toBeVisible();
});

test("component gallery exposes the searchable county combobox in Controls and in edited previews", async ({ page }) => {
  await page.goto("/docs/component-gallery");
  await page.getByRole("button", { name: "Controls", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search components" }).fill("combobox");
  const card = page.getByRole("article", { name: "Combobox" });
  const combo = card.getByRole("combobox", { name: "Search counties" });
  await combo.click();
  const options = card.getByRole("option");
  await expect(options.first()).toHaveAttribute("aria-setsize", /^3\d{3}$/);
  expect(await options.count()).toBeLessThan(20);
  await combo.fill("06037");
  await combo.press("Enter");
  await expect(combo).toHaveValue("Los Angeles County, CA");

  await card.getByRole("button", { name: "Adjust Combobox" }).click();
  await card.getByRole("button", { name: "Edit code" }).click();
  await page.getByRole("textbox", { name: "Model source" }).press("ControlOrMeta+End");
  await page.keyboard.insertText("// edited preview");
  const frame = card.frameLocator("iframe");
  await frame.getByRole("combobox", { name: "Search counties" }).fill("maricopa");
  await expect(frame.getByRole("option")).toHaveAccessibleName("Maricopa County, AZ");
});

test("component gallery moves a Pane tab and runs the edited example in the sandbox", async ({ page }) => {
  await page.goto("/docs/component-gallery");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  const card = page.getByRole("article", { name: "Pane", exact: true });
  await card.getByRole("tab", { name: "Notes" }).click();
  const notes = card.getByRole("textbox", { name: "Map notes" });
  await notes.fill("Keep this note");
  await card.getByRole("button", { name: "Move Notes" }).click();
  await card.getByRole("button", { name: "Right", exact: true }).click();
  await expect(card.getByRole("tablist", { name: "Right" }).getByRole("tab", { name: "Notes" })).toBeVisible();
  await expect(notes).toHaveValue("Keep this note");

  await card.getByRole("button", { name: "Adjust Pane" }).click();
  await card.getByRole("button", { name: "Edit code" }).click();
  await expect(page).toHaveURL(/component=Pane/);
  const code = page.getByRole("textbox", { name: "Model source" });
  await expect(code).toContainText("Pane.Item");
  await code.press("ControlOrMeta+Home");
  await page.keyboard.insertText("// edited preview\n");
  const frame = card.frameLocator("iframe");
  await frame.getByRole("tab", { name: "Layers" }).click();
  await frame.getByRole("switch", { name: "State borders" }).click();
  await card.getByRole("button", { name: "Adjust Pane" }).click();
  await expect(card.getByRole("dialog").getByRole("switch", { name: "State borders" })).not.toBeChecked();
});

test("component gallery scrolls House margins and reranks races after a swing", async ({ page }) => {
  await page.goto("/docs/component-gallery?component=MarginChart");
  const card = page.getByRole("article", { name: "MarginChart" });
  const chart = card.getByRole("region", { name: "District margins" });
  const rows = chart.getByRole("listitem");
  await expect(rows.first()).toContainText("AZ-01");
  await expect(chart.getByText("WI-03")).toHaveCount(0);
  await chart.press("End");
  await expect(chart.getByText("WI-03")).toBeInViewport();

  await card.getByRole("button", { name: "Adjust MarginChart" }).click();
  const panel = card.getByRole("dialog");
  await panel.getByRole("switch", { name: "Closest first" }).click();
  await expect(rows.first()).toContainText("ME-02");
  await expect(rows.first()).toContainText("Tie");
  const swing = panel.getByRole("slider", { name: "Swing toward R (pp)" });
  await swing.press("ArrowRight");
  await swing.press("ArrowRight");
  await expect(rows.first()).toContainText("NY-17");
  await expect(rows.first()).toContainText("Tie");
  const limit = panel.getByRole("slider", { name: "Top N" });
  await limit.press("Home");
  await limit.press("ArrowRight");
  await expect(rows).toHaveCount(2);
  await expect(chart.getByText("R+5.0")).toBeVisible();
  const fit = panel.getByRole("switch", { name: "Adjust to scale" });
  await fit.click();
  await expect(chart.getByText("R+0.5")).toBeVisible();
  await fit.click();
  await expect(chart.getByText("R+5.0")).toBeVisible();
});

test("component gallery updates dependent settings and resets just one example", async ({ page }) => {
  await page.goto("/docs/component-gallery");
  const panel = page.getByRole("dialog");
  const reset = panel.getByRole("button", { name: "Reset controls" });
  const slider = page.getByRole("article", { name: "Slider" });
  const input = slider.locator(".component-sample").getByRole("slider");
  await slider.getByRole("button", { name: "Adjust Slider" }).click();
  await panel.getByRole("combobox", { name: "Step" }).click();
  await panel.getByRole("option", { name: "5", exact: true }).click();
  await panel.getByRole("switch", { name: "Disabled" }).click();
  await expect(input).toHaveAttribute("step", "5");
  await expect(input).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Adjust County" }).click();
  const county = panel.getByRole("combobox", { name: "County" });
  await expect(county).toHaveValue(/04013$/);
  const state = panel.getByRole("combobox", { name: "State" });
  await state.fill("TX");
  await state.press("Enter");
  await expect(county).toHaveValue(/48\d{3}$/);
  await county.click();
  await expect(panel.getByRole("option").first()).toHaveAttribute("aria-setsize", "254");
  await county.fill("Harris County");
  await county.press("Enter");
  await expect(county).toHaveValue(/48201$/);
  await reset.click();
  await expect(county).toHaveValue(/04013$/);
  await expect(input).toBeDisabled();
  await page.keyboard.press("Escape");

  await slider.getByRole("button", { name: "Adjust Slider" }).click();
  await reset.click();
  await expect(input).toBeEnabled();
  await expect(input).toHaveAttribute("step", "1");
});

test("component gallery keeps the examples interactive beside the source editor", async ({ page }) => {
  await page.goto("/docs/component-gallery");
  const bar = page.getByRole("article", { name: "ElectoralBar" });
  const slider = page.getByRole("article", { name: "Slider" });
  await expect(page.locator("iframe")).toHaveCount(0);
  const settings = page.getByRole("dialog");
  const adjustBar = bar.getByRole("button", { name: "Adjust ElectoralBar" });
  const adjustSlider = slider.getByRole("button", { name: "Adjust Slider" });
  const edit = settings.getByRole("button", { name: "Edit code" });
  await bar.hover();
  await expect(settings).toHaveCount(0);
  await adjustBar.focus();
  await adjustBar.press("Enter");
  await expect(settings).toHaveAccessibleName("ElectoralBar settings");
  await expect(page.locator(".cm-content")).toHaveCount(0);
  const button = (await adjustBar.boundingBox())!;
  const panel = (await settings.boundingBox())!;
  expect(panel.x + panel.width).toBeLessThanOrEqual(button.x + button.width + 2);
  const sample = (await bar.locator(".component-sample").boundingBox())!;
  expect(panel.x + panel.width <= sample.x || panel.y >= sample.y + sample.height || panel.y + panel.height <= sample.y).toBe(true);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await adjustBar.click();
  const total = settings.getByRole("slider", { name: "Total votes" });
  const votes = settings.getByRole("slider", { name: "Democratic votes" });
  const labels = settings.locator("label");
  const order = await labels.allTextContents();
  await total.press("ArrowRight");
  await expect(votes).toHaveAttribute("max", "501");
  await expect(labels).toHaveText(order);
  await total.press("ArrowLeft");
  await votes.press("End");
  await expect(bar.getByText("500", { exact: true }).first()).toBeVisible();
  await edit.click();
  await expect(settings).toHaveCount(0);
  const code = page.locator(".cm-content");
  await expect(code).toContainText("ElectoralBar");
  await expect(slider).toBeVisible();
  expect((await bar.boundingBox())!.x).toBeLessThan((await code.boundingBox())!.x);
  await expect(page.locator("iframe")).toHaveCount(0);

  await code.press("ControlOrMeta+Home");
  await page.keyboard.insertText("// local edit\n");
  const frame = bar.frameLocator("iframe");
  await expect(frame.getByText("500", { exact: true })).toBeVisible();
  await expect(bar.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await adjustBar.click();
  await settings.getByRole("slider", { name: "Democratic votes" }).press("Home");
  await expect(frame.getByText("0", { exact: true })).toBeVisible();

  await adjustSlider.click();
  await expect(settings).toHaveAccessibleName("Slider settings");
  await edit.click();
  await expect(code).toContainText("Turnout");
  await code.press("ControlOrMeta+a");
  await page.keyboard.insertText(`import { useParam } from "@models/ui";
export default function Model() {
  const on = useParam("on", true, { label: "Enabled" });
  return <p>{on.value ? "On" : "Off"}</p>;
}`);
  await adjustSlider.click();
  await slider.getByRole("switch", { name: "Enabled" }).click();
  await expect(slider.frameLocator("iframe").getByText("Off")).toBeVisible();
  await code.press("ControlOrMeta+End");
  await page.keyboard.insertText("***");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(slider.frameLocator("iframe").getByText("Off")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(slider.locator("iframe")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.getByRole("button", { name: "ElectoralBar.tsx" }).click();
  await expect(code).toContainText("// local edit");
  await page.getByRole("button", { name: "Close editor" }).click();
  await expect(code).toHaveCount(0);
  await expect(frame.getByText("0", { exact: true })).toBeVisible();
  await adjustBar.click();
  await settings.getByRole("button", { name: "Reset controls" }).click();
  await expect(bar.frameLocator("iframe:visible").getByText("248", { exact: true })).toBeVisible();
  await edit.click();
  await expect(code).toContainText("// local edit");
});

test("component gallery fits the selected card above the mobile editor", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    await page.goto("/docs/component-gallery");
    const card = page.getByRole("article", { name: "Legend" });
    await card.getByRole("button", { name: "Adjust Legend" }).tap();
    const settings = card.getByRole("dialog");
    await expect(settings).toBeInViewport({ ratio: 1 });
    await settings.getByRole("switch", { name: "Reverse colors" }).tap();
    await settings.getByRole("button", { name: "Edit code" }).tap();
    await expect(settings).toHaveCount(0);
    await expect(page.locator(".cm-content")).toContainText("Legend");
    const box = (await card.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual((await page.locator("aside").boundingBox())!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  } finally { await page.close(); }
});

test("Election swing loads local contests on reload and only compares matching units", async ({ page }) => {
  const csv = [
    "contest,office,year,state,seat,unit,name,kind,dem,rep,other,total,status,difference,winner",
    "house-2022-mn-01,house,2022,MN,01,27001,Aitkin,mapped,90,10,0,100,matches,0,",
    "house-2022-mn-02,house,2022,MN,02,27001,Aitkin,mapped,0,300,0,300,matches,0,",
    "house-2022-mn-03,house,2022,MN,03,27003,Anoka,unopposed,,,,,unopposed,,Jane",
    "house-2024-mn-01,house,2024,MN,01,27001,Aitkin,mapped,50,50,0,100,matches,0,",
    "house-2024-mn-03,house,2024,MN,03,27003,Anoka,mapped,65,35,0,100,matches,0,",
    "governor-2025-va,governor,2025,VA,,51001,Accomack,mapped,40,60,0,100,unchecked,,",
    "senate-2018-mn,senate,2018,MN,,27001,Aitkin,mapped,60,40,0,100,matches,0,",
    "senate-2018-mn-special,senate,2018,MN,special,27001,Aitkin,mapped,45,55,0,100,matches,0,",
  ].join("\n");
  await signIn(page, "election_swing");
  const headers = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/data/elections.csv", route => route.fulfill({ status: 404, headers }));
  const editor = await create(page, "elections");
  const frame = page.frameLocator("iframe:visible");
  await expect(frame.getByText(/Presidential sample only/)).toBeVisible();
  await page.route("**/data/elections.csv", route => route.fulfill({ body: csv, headers }));
  await page.goto(editor.replace("/edit/", "/m/"));
  const status = frame.getByRole("status").filter({ hasText: "units comparable" });
  await expect(status).toContainText("1 of 2 units comparable");
  await page.reload();
  await expect(frame.getByRole("heading", { name: "2022 House → 2024 House" })).toBeVisible();
  const tab = (name: string) => frame.getByRole("tab", { name, exact: true }).click();
  async function pick(name: string, option: string, search?: string) {
    const box = frame.getByRole("combobox", { name, exact: true });
    await box.click();
    if (search) await box.fill(search);
    await frame.getByRole("option", { name: option, exact: true }).click();
  }
  await tab("Counties");
  const row = frame.locator("tbody tr").first();
  await expect(row).toContainText("D 55.0 pp");
  await expect(frame.locator("tbody tr").last()).toContainText("Unopposed · Jane");
  await frame.getByRole("button", { name: /Swap/ }).click();
  await expect(row).toContainText("R 55.0 pp");
  await pick("To race", "MN–01", "house-2022-mn-01");
  await expect(row).toContainText("County portion");
  await expect(row).toContainText("No data");
  await pick("To office", "Senate");
  await expect(row).toContainText("D 20.0 pp");
  await pick("To race", "MN special");
  await expect(row).toContainText("R 10.0 pp");
  await pick("From office", "Governor");
  await tab("Map");
  await expect(frame.getByRole("heading", { name: /2025 Governor/ })).toBeVisible();
  await expect(status).toContainText("0 of 2 units comparable");
  await expect(frame.getByText(/No comparable units/)).toBeVisible();
  await frame.getByRole("radio", { name: "From", exact: true }).click();
  await expect(frame.getByText(/No comparable units/)).toHaveCount(0);
});

test("Election swing renders state and district totals and skips redrawn seats", async ({ page }) => {
  // Fictional split, separate ballots and a change of plan in Texas.
  const csv = [
    "contest,office,year,state,seat,unit,name,kind,dem,rep,other,total,status,difference,winner",
    ...["2022","2024"].flatMap(y => [
      `house-${y}-ak-al,house,${y},AK,al,02-HD01,HD1,mapped,55,45,0,100,matches,0,`,
      `house-${y}-ak-al,house,${y},AK,al,HD99,HD99,separate,5,15,0,20,matches,0,`,
      `house-${y}-tx-01,house,${y},TX,01,48001,Anderson,mapped,80,20,0,100,matches,0,`,
      `house-${y}-tx-02,house,${y},TX,02,48001,Anderson,mapped,90,210,0,300,matches,0,`,
    ]),
    "president-2024,president,2024,TX,,48001,Anderson,mapped,240,160,0,400,unchecked,,",
    "president-2024,president,2024,AK,,02-HD01,HD1,mapped,70,30,0,100,unchecked,,",
  ].join("\n");
  const headers = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/data/elections.csv", route => route.fulfill({ body: csv, headers }));
  await page.route("**/data/districts/plans.json", route => route.fulfill({ headers, json: {
    2022: { "0200":"AK", "4801":"old-1", "4802":"old-2" },
    2024: { "0200":"AK", "4801":"new-1", "4802":"new-2" },
  } }));
  await page.route("**/data/districts/2024.topojson", route => route.fulfill({
    headers, path: "../components/public/geo/shapes/cd.topojson",
  }));
  await signIn(page, "election_geography");
  const source = readFileSync("../../examples/elections/model.tsx", "utf8");
  const artifact = await page.request.post("/api/v1/artifacts", {
    data: { title: "Test geography", visibility: "private", files: { "model.tsx": source } },
  });
  expect(artifact.status()).toBe(201);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/m/" + (await artifact.json()).id + "?lite");
  const frame = page.frameLocator("iframe:visible");
  const pick = async (name: string, option: string) => {
    await frame.getByRole("combobox", { name, exact: true }).click();
    await frame.getByRole("option", { name: option, exact: true }).click();
  };
  const tab = (name: string) => frame.getByRole("tab", { name, exact: true }).click();
  await pick("Geography", "State");
  const status = frame.getByRole("status").filter({ hasText: "units comparable" });
  await expect(status).toContainText("2 of 2 units comparable");
  await frame.locator('path[data-id="48"]').first().click();
  const selected = frame.getByRole("region", { name: "Selected results" });
  await expect(selected).toContainText("Texas");
  await expect(selected).toContainText("D 170 · R 230");
  await selected.getByRole("button", { name: "Clear" }).click();
  await pick("Geography", "Congressional district");
  await expect(status).toContainText("1 of 3 units comparable");
  await expect(frame.locator('path[data-id="0200"]').first()).toBeVisible();
  await tab("Districts");
  const alaska = frame.getByRole("row").filter({ hasText: "AK–AL" });
  await expect(alaska).toContainText("120 votes");
  await expect(alaska).toContainText("No change");
  const texas = frame.getByRole("row").filter({ hasText: "TX–01" });
  await expect(texas).toContainText("Different plans");
  await pick("From office", "President");
  await expect(texas).toContainText("No data");
  await frame.getByText("Estimate district results", { exact: true }).click();
  await expect(texas).toContainText("Estimated");
  await expect(texas).toContainText("D 60");
  await expect(texas).toContainText("R 40");
  await expect(texas).toContainText("D 40.0 pp");
  await expect(alaska).not.toContainText("Estimated");
});

test("public presidential tables preview, download and seed a private county map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/datasets");
  for (const [year, rows] of [[2024, "3,144"], [2020, "3,104"], [2016, "3,104"]] as const) {
    const title = year + " US presidential election by county";
    const card = page.getByRole("article").filter({ hasText: title });
    const href = await card.getByRole("link", { name: "Download Arrow" }).getAttribute("href");
    const bytes = await (await page.request.get(href!)).body();
    expect(bytes.subarray(0, 6).toString()).toBe("ARROW1");
    await card.getByRole("link", { name: title }).click();
    const panel = page.locator("#published-table");
    await panel.getByRole("button", { name: "Preview rows" }).click();
    await expect(panel.getByText(`Showing 10 of ${rows} rows`)).toBeVisible();
    await expect(panel.locator("tbody tr")).toHaveCount(10);
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto("/datasets");
  }
  const listing = await (await page.request.get("/datasets.md")).text();
  expect(listing).toContain("datasets/USPres2024Co@1");
  expect(listing).toContain("datasets/USHousePlans@1");
  expect(listing).not.toContain("elections.csv");
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, "returns_" + Date.now());
  await page.goto("/datasets?q=USPres2024Co");
  await page.getByRole("button", { name: "Use in new notebook" }).click();
  await expect(page.getByRole("region", { name: "Input data" })).toContainText("2024 US presidential election by county");
  await page.goto("/p/USPres2024Co");
  await page.getByRole("button", { name: "Remix", exact: true }).click();
  await expect(page.getByRole("region", { name: "Input counts" })).toContainText("Saved snapshot");
  await page.goto("/datasets?view=public");
  await page.getByRole("button", { name: "Create county swing map" }).click();
  await page.waitForURL("**/edit/*");
  await expect(page.frameLocator("iframe").getByText("President by county")).toBeVisible();
});
