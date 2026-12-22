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
