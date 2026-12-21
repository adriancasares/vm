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

test("the SVG stays live if the lazy WebGL module fails", async ({ page }) => {
  await page.route("**/DeckRenderer-*.js", route => route.abort());
  const failed = page.waitForEvent("requestfailed", request => request.url().includes("/DeckRenderer-"));
  await page.goto("/");
  await failed;
  const preview = page.frameLocator("iframe:visible");
  await expect(preview.locator('path[data-level="state"]')).toHaveCount(51);
  await page.getByRole("slider").press("End");
  await expect(preview.getByText("36 Democratic")).toBeVisible();
  await expect(preview.locator("canvas")).toHaveCount(0);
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

test("font files are immutable for a year and the stylesheet can update", async ({ request }) => {
  const sheet = await request.get("/fonts.css");
  expect(sheet.ok()).toBe(true);
  expect(sheet.headers()["cache-control"]).toContain("max-age=0");
  const files = (await sheet.text()).match(/\/fonts\/[\w-]+\.woff2?/g) ?? [];
  if (!files[0]) throw new Error("Expected /fonts.css to reference local font files");
  for (const file of files) expect(file).toMatch(/-[A-Z0-9]{8}\.woff2?$/);
  const font = await request.get(files[0]);
  expect(font.ok()).toBe(true);
  expect(font.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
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

test("lite previews switch geography and keep scoped fills, events and hatching in SVG", async ({ page }) => {
  const gpu: string[] = [];
  page.on("request", request => {
    if (/\/(DeckRenderer|webgl)-/.test(request.url())) gpu.push(request.url());
  });
  await page.goto("/?lite");
  await expect(page.getByRole("link", { name: /Standalone sample/ })).toHaveAttribute("href", "/swingometer?lite");
  const preview = page.frameLocator("iframe:visible");
  await expect(preview.locator('path[data-level="state"]')).toHaveCount(51);
  await page.getByLabel("Example").selectOption("1");
  await expect(preview.locator('path[data-level="cd"]').first()).toBeVisible();
  await page.getByLabel("Boundary layer").selectOption("county");
  await expect(preview.locator('path[data-level="county"][data-id="48201"]')).toBeVisible();
  await expect(preview.locator("canvas")).toHaveCount(0);

  await replaceCode(page, `
    import { useState } from "react";
    import { Map, Fill, Borders, State } from "@models/map";
    export default function Model() {
      const [selected, select] = useState("");
      return <>
        <output>{selected}</output>
        <Map onClick={() => select("map")}>
          <Fill values={{ KS: 0.25 }} missing="#123456" />
          <State id="KS" onClick={e => {
            e.stopPropagation();
            e.preventDefault();
            select(e.unit.id + " " + e.unit.value);
          }}>
            <Fill values={{ KS: 0.5 }} pattern="hatch" />
            <Borders />
          </State>
        </Map>
      </>;
    }`);
  const kansas = preview.locator('path[data-id="20"]');
  await expect(kansas).toHaveAttribute("fill", /^url\(#/);
  await expect(preview.locator("pattern")).toHaveCount(1);
  await expect(preview.locator('path[data-id="48"]')).toHaveCSS("fill", "rgb(18, 52, 86)");
  await kansas.click();
  await expect(preview.locator("output")).toHaveText("20 0.5");
  await expect(preview.locator("canvas")).toHaveCount(0);
  expect(gpu).toEqual([]);
});
