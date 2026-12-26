import { partisan } from "@models/map";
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
  const swing = page.getByRole("slider", { name: "Uniform swing (pp)" });
  await swing.press("End");
  await expect(swing).toHaveAttribute("aria-valuetext", "15");
  await expect(preview.getByText("23 Democratic")).toHaveCount(0);
  const borders = page.getByRole("switch", { name: "State borders" });
  await borders.click();
  await expect(borders).not.toBeChecked();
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

test("a sandboxed map loads metro detail from the release and credits it", async ({ page }) => {
  const areas = new Set<string>();
  page.on("requestfinished", request => {
    const name = /objects\/[0-9a-f]{64}\/(\d{5})\.json$/.exec(request.url())?.[1];
    if (name) areas.add(name);
  });
  await page.goto("/");
  await replaceCode(page, `import { Borders, Map, MetroDetail } from "@models/map";
export default () => <Map geography="county" focus="atlanta" style={{ height: 600 }}>
  <Borders level="county" />
  <MetroDetail />
</Map>;`);
  const preview = page.frameLocator("iframe:visible");
  const name = preview.getByRole("button", { name: "Show the Atlanta area" });
  await expect(name).toBeVisible();
  expect(areas.size).toBe(0);
  await name.hover();
  await expect(preview.locator("text", { hasText: /^Marietta$/ })).toBeVisible();
  await expect(preview.getByText("OpenStreetMap")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Only the one pointed at.
  expect([...areas]).toEqual(["03817"]);
});

test("atlas synchronizes host and in-frame controls on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Example").selectOption("1");
  const preview = page.frameLocator("iframe:visible");
  await expect(preview.locator("canvas")).toBeVisible();
  const layer = page.getByRole("combobox", { name: "Boundary layer" });
  await layer.click();
  await page.getByRole("option", { name: "county", exact: true }).click();
  const combo = preview.getByRole("combobox", { name: "Boundary layer" });
  await expect(combo).toHaveText("Counties");
  await combo.click();
  await expect(preview.getByRole("option", { name: "Counties" })).toHaveAttribute("aria-selected", "true");
  await combo.press("Home");
  await combo.press("Escape");
  await expect(layer).toHaveText("county");
  await combo.click();
  await preview.getByRole("option", { name: "States" }).click();
  await expect(combo).toBeFocused();
  await expect(layer).toHaveText("state");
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
  await expect(heading).toHaveCSS("font-family", /Rubik/);
  await expect(heading).toHaveCSS("font-weight", "500");
  await expect(preview.locator("body")).toHaveCSS("font-family", /Lato/);
  await expect(preview.getByText("23 Democratic")).toHaveCSS("font-family", /Figtree/);
  await expect(page.locator(".controls").getByText("0", { exact: true })).toHaveCSS("font-family", /Figtree/);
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
  await page.getByRole("combobox", { name: "Boundary layer" }).click();
  await page.getByRole("option", { name: "county", exact: true }).click();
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

test("county results and swings keep the selected state and mark missing returns", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?example=counties&lite");
  const frame = page.frameLocator("iframe:visible");
  const view = page.getByRole("combobox", { name: "Election or swing" });
  const state = frame.getByLabel("Zoom to state");
  const county = (id: string) => frame.locator(`path[data-id="${id}"]`);
  const maricopa = county("04013");
  const tooltip = frame.getByRole("tooltip");
  await expect(view).toHaveText("2024");
  await expect(county("09110")).toHaveCSS("fill", "rgb(214, 211, 204)");
  await expect(county("02-HD01")).not.toHaveCSS("fill", "rgb(214, 211, 204)");
  await maricopa.click();
  await expect(state).toHaveValue("AZ");

  const band = (hue: "dem" | "rep", strength: "tilt" | "likely") =>
    `rgb(${partisan.band(hue, strength).join(", ")})`;
  for (const [label, text, color] of [
    ["2024", "2024 · R+3.5", band("rep", "tilt")],
    ["2020", "2020 · D+2.2", band("dem", "tilt")],
    ["2016", "2016 · R+2.8", band("rep", "tilt")],
    ["2016 → 2020", "5.0 pts toward D", band("dem", "likely")],
    ["2020 → 2024", "5.7 pts toward R", band("rep", "likely")],
    ["2016 → 2024", "0.6 pts toward R", band("rep", "tilt")],
  ]) {
    await frame.getByRole("button", { name: label, exact: true }).click();
    await expect(view).toHaveText(label);
    await expect(state).toHaveValue("AZ");
    await expect(maricopa).toHaveCSS("fill", color);
    await maricopa.hover();
    await expect(tooltip).toContainText("Maricopa County, AZ");
    await expect(tooltip).toContainText(text);
  }
  await state.selectOption("");
  await expect(county("02-HD01")).toHaveCSS("fill", "rgb(214, 211, 204)");
  await view.click();
  await page.getByRole("option", { name: "2020", exact: true }).click();
  await expect(frame.getByRole("button", { name: "2020", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("congressional districts draw lines, zoom by state and label on hover", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?example=districts&lite");
  const frame = page.frameLocator("iframe:visible");
  const state = frame.getByLabel("Zoom to state");
  const district = (id: string) => frame.locator(`path[data-id="${id}"]`);
  await expect(frame.getByRole("heading")).toHaveText("Congressional districts");
  await expect(district("5600")).toBeVisible();
  await expect(page.getByRole("slider", { name: "District line width" })).toBeVisible();
  await district("5600").click();
  await expect(state).toHaveValue("WY");
  await district("5600").hover();
  await expect(frame.getByRole("tooltip")).toHaveText("WY-AL");
  await state.selectOption("CO");
  await district("0807").hover();
  await expect(frame.getByRole("tooltip")).toHaveText(/^CO-0\d$/);
  // Focusing a state swaps in its detailed districts, which share the county shoreline.
  const points = async () => (await district("3612").getAttribute("d"))!.match(/-?[\d.]+,-?[\d.]+/g)!.length;
  await state.selectOption("");
  await expect(state).toHaveValue("");
  const national = await points();
  await state.selectOption("NY");
  await expect.poll(points).toBeGreaterThan(national * 3);

  // A metro view frames the city and loads detail for every state it overlaps.
  await state.selectOption("");
  await expect.poll(points).toBe(national);
  const jersey = async () => (await district("3410").getAttribute("d"))!.match(/-?[\d.]+,-?[\d.]+/g)!.length;
  const jerseyNational = await jersey();
  // Water only shows zoomed in.
  await expect(frame.locator("path[data-water]")).toHaveCount(0);
  await state.selectOption("new-york");
  await expect.poll(points).toBeGreaterThan(national * 3);
  await expect.poll(jersey).toBeGreaterThan(jerseyNational * 2);
  // Each state in the metro view draws its own water.
  await expect(frame.locator('path[data-water$="-water-36"]').first()).toBeAttached();
  await expect(frame.locator('path[data-water$="-water-34"]').first()).toBeAttached();
  // Clicking a district inside a metro view keeps the view.
  await district("3612").click({ force: true });
  await expect(state).toHaveValue("new-york");
});
