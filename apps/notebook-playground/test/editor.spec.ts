import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseNotebook } from "@models/notebook";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", e => { throw e; });
  await page.goto("/");
  await expect(page.getByRole("img", { name: "trips by date" })).toBeVisible();
});

async function drag(page: Page, from: number, to: number, after: boolean) {
  const grip = page.getByRole("button", { name: "Drag or open block " + from + " menu" });
  const target = await page.locator(".tiptap > *").nth(to - 1).boundingBox();
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(target!.x + 70, target!.y + (after ? target!.height - 2 : 2), { steps: 8 });
  await expect(page.locator(".marker")).toBeVisible();
}

test("show the hovered block's controls across the gutter and on keyboard focus", async ({ page }) => {
  const rows = page.locator(".handle");
  await expect(rows.first()).toHaveCSS("opacity", "0");
  await page.locator(".cell pre").first().hover();
  await expect(rows.nth(1)).toHaveCSS("opacity", "1");
  const grip = rows.nth(1).getByRole("button").last();
  const rect = (await grip.boundingBox())!;
  await page.mouse.move(rect.x + rect.width + 5, rect.y + 12);
  await expect(rows.nth(1)).toHaveCSS("opacity", "1");
  await grip.hover();
  await expect(rows.nth(1)).toHaveCSS("opacity", "1");
  await page.locator("header").hover();
  await expect(rows.nth(1)).toHaveCSS("opacity", "0");
  await grip.focus();
  await expect(rows.nth(1)).toHaveCSS("opacity", "1");
});

test("click below the last block and type without a prompt or an extra undo step", async ({ page }) => {
  const canvas = page.locator("#canvas");
  const { height } = (await canvas.boundingBox())!;
  const below = () => canvas.click({ position: { x: 45, y: height - 24 } });
  await below();
  await below();
  const line = page.locator(".tiptap > p:last-child");
  await expect(line).toBeEmpty();
  expect(await line.evaluate(p => getComputedStyle(p, "::before").content)).toBe("none");
  await page.keyboard.type("Notes");
  await expect(line).toHaveText("Notes");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(line).toBeEmpty();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("drag, cancel, drop and undo keep a query together with its output", async ({ page }) => {
  const first = page.locator(".tiptap > *").first();
  await drag(page, 2, 1, false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(first).toContainText("How does");
  await drag(page, 2, 1, false);
  await page.mouse.up();
  await expect(first.locator(".plot")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(first).toContainText("How does");
  await drag(page, 1, 3, true);
  await page.mouse.up();
  await expect(page.locator(".tiptap > *").nth(2)).toContainText("How does");
  await page.reload();
  await expect(first.locator(".plot")).toBeVisible();
});

test("drag feedback tracks the pointer and a drop settles without moving the viewport", async ({ page }) => {
  const blocks = page.locator(".tiptap > *");
  const grip = page.getByRole("button", { name: "Drag or open block 2 menu" });
  await grip.hover();
  const origin = (await grip.boundingBox())!;
  const first = (await blocks.first().boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(origin.x + 50, origin.y + 12);
  await expect(page.locator(".ghost")).toBeVisible();
  await expect(page.locator(".marker")).toBeHidden();
  await page.mouse.move(first.x + 30, first.y + 3);
  const line = (await page.locator(".marker").boundingBox())!;
  expect(Math.abs(line.y - (first.y - 7))).toBeLessThan(1);
  const top = await page.evaluate(() => window.scrollY);
  await page.mouse.up();
  await expect(blocks.first().locator(".plot")).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(top);
  expect(await blocks.evaluateAll(els => els.flatMap(el => el.getAnimations()).length)).toBe(0);
  await expect(page.locator(".ghost, .marker")).toHaveCount(0);
});

test("click the grip for actions or reorder with the keyboard", async ({ page }) => {
  const intro = page.locator(".tiptap > p").first();
  await page.getByRole("button", { name: "Drag or open block 1 menu" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByText(/How does ridership/)).toHaveCount(2);
  await page.getByRole("button", { name: "Drag or open block 1 menu" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText(/How does ridership/)).toHaveCount(1);
  await intro.click();
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect(page.locator(".tiptap > *").first().locator(".plot")).toBeVisible();
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect(page.locator(".tiptap > *").first()).toContainText("How does");
});

test("the selected output view travels with a block", async ({ page }) => {
  await page.getByRole("button", { name: "Table", exact: true }).first().click();
  await page.getByRole("button", { name: "Drag or open block 2 menu" }).click();
  await page.getByRole("menuitem", { name: "Move down" }).click();
  await expect(page.locator(".tiptap > *").nth(2).locator("tbody tr")).toHaveCount(30);
});

test("insert with slash and plus, format in place and export the draft", async ({ page }) => {
  await page.getByRole("button", { name: "Toolbar style" }).click();
  await page.getByRole("menuitem", { name: "Sticky" }).click();
  await page.getByLabel("Notebook title").fill("Changes");
  await page.locator(".tiptap > p").first().click({ position: { x: 770, y: 12 } });
  await page.keyboard.press("Enter");
  await page.keyboard.type("/head");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("New section");
  await expect(page.locator("h2").first()).toHaveText("New section");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Bold" }).click();
  await page.keyboard.type("Take note");
  await expect(page.locator("p strong").last()).toHaveText("Take note");
  await page.getByRole("button", { name: "Insert after block 3" }).click();
  await page.getByRole("menuitem", { name: "Python" }).click();
  await page.keyboard.type("print(42)");
  await expect(page.locator("pre code").first()).toHaveText("print(42)");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export notebook" }).click();
  const file = await download;
  const notebook = parseNotebook(readFileSync(await file.path(), "utf8"));
  expect(notebook.title).toBe("Changes");
  expect(notebook.blocks.slice(1, 4)).toMatchObject([
    { content: "## New section" }, { content: "**Take note**" },
    { language: "python", source: { code: "print(42)" } },
  ]);
});

test("editing SQL clears old output, reports errors and runs a corrected query", async ({ page }) => {
  const cell = page.locator(".cell").first();
  await cell.getByRole("button", { name: "Table" }).click();
  await expect(cell.locator("tbody tr")).toHaveCount(30);
  await cell.locator("pre code").click();
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  await expect(cell.locator("table")).toHaveCount(0);
  await cell.locator(".run").click();
  await expect(cell.locator(".error")).toBeVisible();
  await page.keyboard.press("Backspace");
  await page.keyboard.type(" ");
  await page.keyboard.press("Control+Enter");
  await expect(cell.locator(".plot")).toBeVisible();
});

test("start blank and run a new query from the keyboard", async ({ page }) => {
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Notebook options" }).click();
  await page.getByRole("menuitem", { name: "New blank notebook" }).click();
  await page.keyboard.type("Scratch");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/sql");
  await page.keyboard.press("Enter");
  await page.keyboard.type("SELECT 123 AS answer");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("cell", { name: "123" })).toBeVisible();
  await expect(page.getByLabel("Notebook title")).toHaveValue("Scratch");
});

test("narrow layout keeps drag grips and notebook within reach", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Drag or open block 1 menu" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await drag(page, 2, 1, false);
  await page.mouse.up();
  await expect(page.locator(".tiptap > *").first().locator(".plot")).toBeVisible();
});

test("source shows the current export and lets you inspect the implementation", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByLabel("Notebook title").fill("My notebook");
  await page.getByRole("button", { name: "View source" }).click();
  const viewer = page.getByRole("dialog");
  const source = await viewer.locator("pre").innerText();
  expect(source).toContain('title = "My notebook"');
  expect(source).toContain("FROM bike_share");
  await viewer.getByRole("button", { name: "Copy source" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(source);
  await viewer.getByLabel("Source file").selectOption({ label: "output.ts" });
  await expect(viewer.locator("pre")).toContainText("function chart(");
  await page.keyboard.press("Escape");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export notebook" }).click();
  expect(readFileSync(await (await download).path(), "utf8")).toBe(source);
});

test("Backspace at a heading boundary keeps its words out of the preceding SQL cell", async ({ page }) => {
  const block = page.locator(".tiptap > *").nth(2);
  await block.click({ position: { x: 1, y: 14 } });
  await page.keyboard.press("Backspace");
  await expect(page.locator(".tiptap > p").nth(1)).toHaveText("Weekdays vs. weekends");
  await expect(page.locator(".cell").first().locator(".plot")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".tiptap h2")).toHaveText("Weekdays vs. weekends");
});

test("redo leaves focus in a field selected immediately afterwards", async ({ page }) => {
  await page.locator(".tiptap > p").first().click();
  await page.keyboard.type("Edit");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).evaluate(async button => {
    button.focus();
    (button as HTMLButtonElement).click();
    document.querySelector<HTMLInputElement>("#title")!.focus();
    await new Promise(requestAnimationFrame);
  });
  await expect(page.locator("#title")).toBeFocused();
  await expect(page.locator(".tiptap > p").first()).toContainText("Edit");
});

test("deleting a selected heading or using its menu leaves an editable paragraph", async ({ page }) => {
  const heading = page.locator(".tiptap h2");
  const paragraph = page.locator(".tiptap > p").nth(1);
  await heading.click();
  await heading.evaluate(el => window.getSelection()!.selectAllChildren(el));
  await expect(page.getByRole("toolbar")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(paragraph).toHaveText("");
  await expect(page.getByRole("toolbar")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(heading).toHaveText("Weekdays vs. weekends");
  await page.getByRole("button", { name: "Drag or open block 3 menu" }).click();
  await page.getByRole("menuitem", { name: "Delete heading" }).click();
  await page.keyboard.type("Replacement");
  await expect(paragraph).toHaveText("Replacement");
  await expect(page.locator(".tiptap > *")).toHaveCount(6);
});

test("new empty headings accept text and return to paragraphs when cleared", async ({ page }) => {
  for (const level of [1, 2, 3]) {
    await page.getByRole("button", { name: "Insert after block 1" }).click();
    await page.getByRole("menuitem", { name: "Heading " + level }).click();
    const heading = page.locator(".tiptap > h" + level).first();
    await expect(heading).toHaveText("");
    if (level === 1) {
      await page.keyboard.type("X");
      await expect(heading).toHaveText("X");
    }
    await page.keyboard.press(level === 3 ? "Delete" : "Backspace");
    await page.keyboard.type("Body");
    await expect(page.locator(".tiptap > p").nth(1)).toHaveText("Body");
  }
});
