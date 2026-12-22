import { test, expect, type Page } from "@playwright/test";

async function choose(page: Page, name: string) {
  await page.getByRole("button", { name: "Toolbar style" }).click();
  await page.getByRole("menuitem", { name }).click();
  await expect(page.getByRole("button", { name: "Toolbar style" })).toContainText(name);
}

test("bubble formats a selection and floating follows a caret in prose", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("toolbar");
  const first = page.locator(".tiptap > p").first();
  await expect(bar).toBeHidden();
  await first.dblclick({ position: { x: 110, y: 12 } });
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.y).toBeLessThan((await first.boundingBox())!.y);
  await bar.getByRole("button", { name: "Italic" }).click();
  await expect(first.locator("em")).toHaveText("ridership");
  await page.keyboard.press("ArrowRight");
  await expect(bar).toBeHidden();
  await choose(page, "Floating");
  await expect(bar).toBeVisible();
  const before = (await bar.boundingBox())!.y;
  await page.locator(".tiptap h2").click();
  expect((await bar.boundingBox())!.y).toBeGreaterThan(before);
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await page.locator("pre code").first().dblclick();
  await expect(bar).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(first.locator("em")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".picker")).toContainText("Floating");
  await page.goto("/?toolbar=bubble");
  await expect(page.locator(".picker")).toContainText("Bubble");
});

test("sticky, fixed and inline respond differently to scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1240, height: 700 });
  await page.goto("/");
  await expect(page.locator(".plot")).toBeVisible();
  const top = async () => (await page.getByRole("toolbar").boundingBox())!.y;
  const scroll = (y: number) => page.evaluate(y => window.scrollTo(0, y), y);
  await choose(page, "Sticky");
  const start = await top();
  await scroll(330);
  const pinned = await top();
  expect(pinned).toBeLessThan(start);
  expect(pinned).toBeGreaterThan(0);
  await choose(page, "Fixed");
  await scroll(0);
  expect(await top()).toBe(pinned);
  await choose(page, "Inline");
  expect(await top()).toBe(start);
  await scroll(330);
  expect(await top()).toBeLessThan(0);
  await choose(page, "Bubble");
  await expect(page.getByRole("toolbar")).toBeHidden();
});

test("small screens keep the bubble inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 750 });
  await page.goto("/");
  await page.locator(".tiptap p").first().dblclick({ position: { x: 10, y: 12 } });
  const box = (await page.getByRole("toolbar").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});

test("bubble waits for pointer release, keeps the selection and dismisses on outside actions", async ({ page }) => {
  await page.goto("/");
  const intro = page.locator(".tiptap > p").first();
  const bar = page.getByRole("toolbar");
  const rect = (await intro.boundingBox())!;
  await page.mouse.move(rect.x + 420, rect.y + 12);
  await page.mouse.down();
  await page.mouse.move(rect.x + 88, rect.y + 12, { steps: 12 });
  await expect(bar).toBeHidden();
  await page.mouse.up();
  await expect(bar).toBeVisible();
  const selected = () => page.evaluate(() => window.getSelection()!.toString());
  const words = await selected();
  expect(words.length).toBeGreaterThan(10);
  await bar.getByRole("button", { name: "Bold" }).click();
  await bar.getByRole("button", { name: "Italic" }).click();
  expect(await selected()).toBe(words);
  await bar.getByRole("button", { name: "Text style" }).click();
  const menu = (await page.getByRole("menu").boundingBox())!;
  const range = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().toJSON());
  expect(menu.y >= range.bottom || menu.y + menu.height <= range.top).toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(bar).toBeVisible();
  await page.getByRole("button", { name: "Table", exact: true }).first().click();
  await expect(bar).toBeHidden();
  await intro.dblclick({ position: { x: 110, y: 12 } });
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(bar).toBeVisible();
});

test("bubble flips below text near the header and hides beyond the viewport", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("toolbar");
  const intro = page.locator(".tiptap > p").first();
  await intro.dblclick({ position: { x: 110, y: 12 } });
  await expect(bar).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 170));
  const bottom = await intro.evaluate(el => el.getBoundingClientRect().bottom);
  await expect.poll(async () => (await bar.boundingBox())?.y).toBeGreaterThan(bottom);
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect(bar).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(bar).toBeVisible();
});

test("mixed selections spanning SQL and selections inside code skip the bubble", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("toolbar");
  await page.locator("pre code").first().dblclick();
  await expect(bar).toBeHidden();
  await page.locator(".tiptap p").first().click();
  await page.evaluate(() => {
    const first = document.querySelector(".tiptap p")!.firstChild!;
    const last = document.querySelector(".tiptap h2")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(first, 2, last, 3);
  });
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain("bike_share");
  await expect(bar).toBeHidden();
});

test("a wrapped selection can change to a heading and keep the entire bubble usable", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 320, height: 720 } });
  await page.goto("/");
  await page.locator(".tiptap p").first().tap();
  await page.evaluate(() => {
    const intro = document.querySelector(".tiptap p")!;
    window.getSelection()!.selectAllChildren(intro);
  });
  const bar = page.getByRole("toolbar");
  await bar.getByRole("button", { name: "Text style" }).tap();
  await page.getByRole("menuitem", { name: "Heading 2" }).tap();
  await expect(page.locator(".tiptap h2").first()).toContainText("How does");
  await expect(bar).toBeVisible();
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height).toBeLessThan((await page.locator(".tiptap h2").first().boundingBox())!.y);
  await page.close();
});
