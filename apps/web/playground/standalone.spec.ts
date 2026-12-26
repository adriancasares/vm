/// <reference lib="dom" />
import { chromium, expect, test } from "@playwright/test";

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(release => { resolve = release; });
  return { promise, resolve };
}

test("the published map is visible with scripts disabled", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    const response = await page.goto("/swingometer");
    expect(response!.headers()["content-security-policy"]).toContain("sandbox allow-scripts");
    await expect(page.locator("path[data-state]")).toHaveCount(51);
    await expect(page.locator('path[data-state="20"]')).toBeVisible();
    await expect(page.getByRole("heading")).toHaveCSS("font-family", /Rubik/);
    await expect(page.getByText("23 Democratic")).toBeVisible();
    await expect(page.getByRole("slider")).toBeDisabled();
    await expect(page.getByRole("switch", { name: "State borders" })).toBeDisabled();
  } finally {
    await page.close();
  }
});

test("lite hydrates the original paths and works without geometry requests or deck.gl", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  const viewer = gate();
  await page.route("**/viewer/main.js", async route => {
    await viewer.promise;
    await route.continue();
  });
  await page.goto("/swingometer?lite", { waitUntil: "commit" });
  const kansas = page.locator('path[data-state="20"]');
  const original = await kansas.elementHandle();
  viewer.resolve();
  const slider = page.getByRole("slider");
  await expect(slider).toBeEnabled();
  await slider.press("End");
  await expect(page.getByText("36 Democratic")).toBeVisible();
  await kansas.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Kansas · D+3.0");
  await page.getByRole("switch", { name: "State borders" }).press("Space");
  await expect(kansas).toHaveAttribute("stroke", "none");
  await kansas.click();
  await expect(page.getByRole("heading")).toHaveText("Kansas");
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("23 Democratic")).toBeVisible();
  expect(await original.evaluate(node => node.isConnected)).toBe(true);
  expect(requests.filter(url => /DeckStates|\/data\/|editor|frame|react\.js/.test(url))).toEqual([]);
});

test("the first visible deck.gl frame already fits the map", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 745 });
  await page.goto("/swingometer?lite");
  const map = page.locator(".map");
  // Polling after the click would miss a single frame at the default canvas size.
  await map.evaluate(host => {
    const observer = new MutationObserver(() => {
      const canvas = host.querySelector<HTMLCanvasElement>('[data-renderer="deck"] canvas');
      if (!canvas) return;
      observer.disconnect();
      host.dataset.firstFrame = JSON.stringify([canvas.width, canvas.height]);
    });
    observer.observe(host, { subtree: true, attributes: true, attributeFilter: ["data-renderer"] });
  });
  await page.getByRole("button", { name: "Switch to normal" }).click();
  await expect(map).toHaveAttribute("data-first-frame", /.+/);
  const [width, height] = JSON.parse((await map.getAttribute("data-first-frame"))!);
  const box = (await map.boundingBox())!;
  expect(Math.abs(width - box.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(height - box.height)).toBeLessThanOrEqual(1);
});

test("switching from lite to normal keeps the scenario and removes only the lite flag", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/swingometer?lite&example=1#map");
  const button = page.getByRole("button", { name: "Switch to normal" });
  await expect(button).toBeVisible();
  await page.getByRole("slider").press("End");
  await page.getByRole("switch", { name: "State borders" }).click();
  await page.locator('path[data-state="20"]').click();
  await button.click();
  await expect(page).toHaveURL(/\/swingometer\?example=1#map$/);
  await expect(button).toHaveCount(0);
  await expect(page.locator('[data-renderer="deck"] canvas')).toBeVisible();
  await expect(page.getByRole("heading")).toHaveText("Kansas");
  await expect(page.getByRole("slider")).toHaveValue("15");
  await expect(page.getByRole("switch", { name: "State borders" })).not.toBeChecked();
  await expect(page.getByText("36 Democratic")).toBeVisible();
});

test("deck.gl zoom keeps Maine under the pointer halfway to the center", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 745 });
  await page.clock.install();
  await page.goto("/swingometer?lite");
  const maine = (await page.locator('path[data-state="23"]').boundingBox())!;
  const x = maine.x + maine.width / 2;
  const y = maine.y + maine.height / 2;
  await page.getByRole("button", { name: "Switch to normal" }).click();
  const canvas = page.locator('[data-renderer="deck"] canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  await page.clock.pauseAt(new Date(Date.now() + 200));
  await page.mouse.click(x, y);
  await page.mouse.move(5, 5);
  await page.clock.runFor(304);
  await expect(page.getByRole("heading")).toHaveText("Maine");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.mouse.move((x + centerX) / 2, (y + centerY) / 2);
  await page.clock.runFor(32);
  await expect(page.getByRole("tooltip")).toContainText("Maine");
  await page.clock.runFor(400);
  await page.mouse.move(centerX, centerY);
  await page.clock.runFor(32);
  await expect(page.getByRole("tooltip")).toContainText("Maine");
});

test("a delayed first draw preserves focus, borders and the latest swing", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const geometry = gate();
  const loading = page.waitForRequest("**/data/objects/*.json");
  await page.route("**/data/objects/*.json", async route => {
    await geometry.promise;
    await route.continue();
  });
  await page.goto("/swingometer");
  await loading;
  const slider = page.getByRole("slider");
  const kansas = page.locator('path[data-state="20"]');
  await expect(kansas).toBeVisible();
  await kansas.click();
  await expect(page.getByRole("heading")).toHaveText("Kansas");
  await page.getByRole("switch", { name: "State borders" }).click();
  await slider.press("Home");
  await slider.press("End");
  await expect(page.getByText("36 Democratic")).toBeVisible();
  await expect(kansas).toHaveAttribute("stroke", "none");
  geometry.resolve();
  const canvas = page.locator('[data-renderer="deck"] canvas');
  await expect(canvas).toBeVisible();
  await expect(kansas).toHaveCount(0);
  await expect(page.getByRole("heading")).toHaveText("Kansas");
  await expect(page.getByRole("switch", { name: "State borders" })).not.toBeChecked();
  await expect(slider).toHaveValue("15");
  await canvas.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Kansas · D+3.0");
  await slider.press("Home");
  await expect(page.getByRole("tooltip")).toHaveText("Kansas · R+27.0");
  await page.getByRole("button", { name: "All states" }).click();
  await expect(page.getByRole("heading")).toHaveText("State by state");
  expect(errors).toEqual([]);
});

for (const failure of ["**/DeckStates-*.js", "**/data/objects/*.json"]) {
  test("SVG stays interactive when loading fails for " + failure, async ({ page }) => {
    const failed = page.waitForEvent("requestfailed");
    await page.route(failure, route => route.abort());
    await page.goto("/swingometer");
    await failed;
    await page.getByRole("slider").press("End");
    await expect(page.getByText("36 Democratic")).toBeVisible();
    await page.locator('path[data-state="20"]').click();
    await expect(page.getByRole("heading")).toHaveText("Kansas");
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("a burst of input moves the slider immediately and applies the final SVG projection", async ({ page }) => {
  await page.clock.install();
  await page.goto("/swingometer?lite");
  const slider = page.getByRole("slider");
  await expect(slider).toBeEnabled();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await slider.press("Home");
  await page.clock.runFor(60);
  await slider.press("End");
  await expect(slider).toHaveValue("15");
  await expect(page.getByText("D+15.0 pp")).toBeVisible();
  await expect(page.getByText("23 Democratic")).toBeVisible();
  await page.clock.runFor(41);
  await expect(page.getByText("36 Democratic")).toBeVisible();
});

test("without WebGL skip the GPU download and keep the slider working", async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ["--disable-webgl"] });
  try {
    const page = await browser.newPage({ baseURL });
    const requests: string[] = [];
    page.on("request", request => requests.push(request.url()));
    await page.goto("/swingometer");
    await expect(page.getByRole("slider")).toBeEnabled();
    await page.getByRole("slider").press("End");
    await expect(page.getByText("36 Democratic")).toBeVisible();
    expect(requests.filter(url => url.includes("DeckStates"))).toEqual([]);
  } finally {
    await browser.close();
  }
});
