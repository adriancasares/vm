import { expect, test, type Page } from "@playwright/test";

async function replaceCode(page: Page, code: string) {
  const editor = page.locator(".cm-content");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(code);
}

test("an isolated data-backed map responds to controls and survives failed edits", async ({ page }) => {
  await page.goto("/");
  const preview = page.frameLocator("iframe:visible");
  await expect(preview.locator("canvas")).toBeVisible();
  await expect(preview.getByText("23 Democratic")).toBeVisible();
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(async () => {
    await preview.locator("canvas").hover();
    await expect(preview.getByRole("tooltip")).toBeVisible({ timeout: 750 });
  }).toPass({ timeout: 10000 });
  await page.getByRole("slider").press("End");
  await expect(preview.getByText("23 Democratic")).toHaveCount(0);
  await page.getByLabel("State borders").uncheck();
  await replaceCode(page, "const broken = ;");
  await expect(page.getByRole("alert")).toContainText("model.tsx");
  await expect(preview.locator("canvas")).toBeVisible();
  await replaceCode(page, 'export default function Broken(){throw Error("bad edit")}');
  await expect(page.getByRole("alert")).toContainText("bad edit");
  await expect(preview.locator("canvas")).toBeVisible();
  await replaceCode(page, 'export default () => <h1>Recovered</h1>');
  await expect(preview.getByRole("heading")).toHaveText("Recovered");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("atlas synchronizes host and in-frame controls on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Example").selectOption("1");
  const preview = page.frameLocator("iframe:visible");
  await expect(preview.locator("canvas")).toBeVisible();
  const layer = page.getByLabel("Boundary layer");
  await layer.selectOption("county");
  await expect(preview.getByRole("combobox")).toHaveValue("county");
  await preview.getByRole("combobox").selectOption("state");
  await expect(layer).toHaveValue("state");
  await expect(preview.locator("canvas")).toBeVisible();
  await expect(preview.getByRole("alert")).toHaveCount(0);
});

test("editor and sandbox load the local typefaces under their own policies", async ({ page }) => {
  await page.goto("/");
  const preview = page.frameLocator("iframe:visible");
  const code = page.locator(".cm-scroller");
  const heading = preview.getByRole("heading").first();
  await expect(code).toHaveCSS("font-family", /IBM Plex Mono/);
  await expect(heading).toHaveCSS("font-family", /Manrope/);
  await expect(preview.locator("body")).toHaveCSS("font-family", /Lato/);
  await expect(preview.getByText("23 Democratic")).toHaveCSS("font-family", /Manrope/);
  await expect(page.locator(".controls output")).toHaveCSS("font-family", /Manrope/);
  for (const element of [code, heading, page.locator(".brand"), preview.locator("body")]) {
    const loaded = await element.evaluate(async node => {
      const style = getComputedStyle(node);
      const faces = await document.fonts.load(`${style.fontSize} ${style.fontFamily}`);
      return faces.some(face => face.status === "loaded");
    });
    expect(loaded).toBe(true);
  }
});
