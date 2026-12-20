import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, userId: string) {
  await page.goto("/");
  await page.getByLabel("Local user ID").fill(userId);
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await expect(page.getByText(userId.toLowerCase(), { exact: true })).toBeVisible();
}

async function create(page: Page, starter = "hello", source?: string) {
  await page.getByLabel("Start from").selectOption(starter);
  await page.getByLabel("Title").fill("Browser test");
  if (source) await page.locator('textarea[name="source"]').fill(source);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/edit/*");
  return page.url();
}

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

test("unlisted viewers see only the published revision", async ({ page, browser }) => {
  await signIn(page, "preview_publisher");
  await page.getByLabel("Visibility").selectOption("unlisted");
  const editor = await create(page);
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

test("the public index excludes drafts and links, and sign-in opens only my collection", async ({ page, browser, baseURL }) => {
  const suffix = Date.now();
  await signIn(page, "gallery_" + suffix);
  const titles = ["Published", "Private", "Unlisted", "Unpublished"].map(name => name + " " + suffix);
  const ids: string[] = [];
  for (const [i, visibility] of ["public", "private", "unlisted", "public"].entries()) {
    const created = await page.request.post("/api/v1/artifacts", {
      data: { title: titles[i], visibility, files: { "model.tsx": "export default () => null" } },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    ids.push(id);
    if (i !== 3) expect((await page.request.post(`/api/v1/artifacts/${id}/publish`, { data: {} })).ok()).toBe(true);
  }
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your artifacts" })).toBeVisible();
  for (const title of titles) await expect(page.getByText(title, { exact: true })).toBeVisible();

  const visitor = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  try {
    const response = await visitor.goto("/");
    const html = await response!.text();
    await expect(visitor.getByRole("heading", { name: "Public artifacts" })).toBeVisible();
    await expect(visitor.getByRole("link", { name: titles[0] })).toHaveAttribute("href", "/m/" + ids[0]);
    for (const value of [...titles.slice(1), ...ids.slice(1)]) expect(html).not.toContain(value);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  } finally {
    await visitor.close();
  }

  await page.context().clearCookies();
  await signIn(page, "reader_" + suffix);
  await expect(page.getByText(titles[0])).toHaveCount(0);
  await page.getByRole("link", { name: "Public artifacts" }).click();
  await expect(page.getByText(titles[0])).toBeVisible();
  for (const title of titles.slice(1)) await expect(page.getByText(title)).toHaveCount(0);
});
