import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { example, hello, publish, session } from "./browser";

async function signIn(page: Page, userId: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Local user ID").fill(userId);
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await expect(page.getByText(userId.toLowerCase(), { exact: true })).toBeVisible();
}

test("the public agent skill matches the repository and is linked from docs and the Markdown index", async ({ page }) => {
  const skill = await readFile(new URL("../../../.agents/skills/votermodels/SKILL.md", import.meta.url), "utf8");
  const response = await page.request.get("/skill.md");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
  expect(await response.text()).toBe(skill);
  expect(await (await page.request.get("/index.md")).text()).toContain("[Agent skill](/skill.md)");
  await page.goto("/docs");
  await expect(page.getByRole("link", { name: "Agent skill (Markdown)" })).toHaveAttribute("href", "/skill.md");
});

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

test("the component gallery follows the docs heading style", async ({ page }) => {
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

test("private pages open for their owner and stay hidden from other accounts", async ({ page }) => {
  await signIn(page, "Preview_owner");
  const { url } = await publish(page, await session(page, "preview_owner"), hello);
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
});

test("old viewer links follow renames without exposing private titles or indexing query variants", async ({ page, browser, baseURL }) => {
  const account = await session(page, "viewer_urls");
  const draft = await publish(page, account, hello);
  const { id } = draft;
  const legacy = `/m/${id}`;
  const first = `/m/2028-state-swing-${id}`;
  const current = `/m/${encodeURIComponent("são-paulo")}-${id}`;
  const reader = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    const denied = await reader.request.get(legacy, { maxRedirects: 0 });
    expect(denied.status()).toBe(404);
    expect(denied.headers().location).toBeUndefined();

    const release = await publish(page, account, hello, { visibility: "public", title: "2028 — State Swing!" }, draft);
    expect((await reader.request.get(first, { maxRedirects: 0 })).status()).toBe(200);
    await publish(page, account, hello, { visibility: "public", title: "São Paulo" }, release);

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

test("the published swingometer loads synthetic data and responds to host controls", async ({ page }) => {
  const { url } = await publish(page, await session(page, "preview_map"), example("swingometer"));
  await page.goto(url);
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
  const library = page.locator('link[rel="prefetch"][href="/library.data"]');
  const docs = page.locator('link[rel="prefetch"][href="/docs.data"]');
  await expect(library).toHaveCount(0);
  await main.getByText("My Library").hover();
  await expect(library).toHaveCount(1);
  await expect(docs).toHaveCount(0);
  await main.getByText("Docs").focus();
  await expect(docs).toHaveCount(1);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("slow page changes show progress over the current page until the next page is ready", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  const progress = page.getByRole("progressbar", { name: "Loading page" });
  await expect(progress).toHaveCount(0);
  const release = await holdResources(page, "**/library.data*", "fetch");
  try {
    await main.getByText("My Library").click();
    await expect(progress).toBeVisible();
    await expect(progress).toHaveCSS("height", "2px");
    await expect(main.getByText("Explore")).toHaveAttribute("aria-current", "page");
  } finally {
    release();
  }
  await expect(main.getByText("My Library")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".navigation-progress")).toHaveCount(0);
});

for (const width of [390, 1440]) {
  test(`the viewer keeps the same sandbox and layout across hydration at ${width}px`, async ({ page }) => {
    const { url } = await publish(page, await session(page, "preview_early"), example("swingometer"));
    await page.setViewportSize({ width, height: 844 });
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
  const { url } = await publish(page, await session(page, "preview_late"), hello);
  const release = await holdResources(page, "http://127.0.0.1:8788/frame.js", "script");
  await page.goto(url, { waitUntil: "domcontentloaded" });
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
  const { url } = await publish(page, await session(page, "preview_fonts"), hello);
  const release = await holdResources(page, "http://127.0.0.1:8788/fonts/*", "font");
  try {
    await page.goto(url);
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
  const { url } = await publish(page, await session(page, "preview_draw"), example("swingometer"));
  const release = await holdResources(page, "**/data/objects/*.topojson", "fetch");
  try {
    await page.goto(url);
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
  const { url } = await publish(page, await session(page, "preview_throttled"), example("swingometer"));
  await page.addInitScript(() => {
    if (window !== top) window.requestAnimationFrame = () => 0;
  });
  await page.goto(url + "?lite");
  await expect(page.frameLocator("iframe").locator('path[data-level="state"]')).toHaveCount(51);
  // The three-second fallback must not be what reveals an already complete map.
  await expect(page.locator("iframe")).toBeVisible({ timeout: 1500 });
  await expect(page.getByRole("slider")).toBeVisible();
});

test("the visible SVG stays interactive until WebGL takes over the same view", async ({ page }) => {
  const { url } = await publish(page, await session(page, "preview_upgrade"), example("swingometer"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const release = await holdResources(page, "**/DeckRenderer-*.js", "script");
  try {
    const upgrade = page.waitForRequest("**/DeckRenderer-*.js");
    await page.goto(url);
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

test("guests see an unlisted page from its link and the latest published version", async ({ page, browser, baseURL }) => {
  const account = await session(page, "preview_publisher");
  const options = { title: "Unlisted " + Date.now(), visibility: "unlisted" as const };
  const first = await publish(page, account, hello, options);
  const guest = await browser.newPage({ baseURL });
  try {
    const listing = await guest.goto("/");
    expect(await listing!.text()).not.toContain(options.title);
    await guest.goto(first.url);
    const heading = guest.frameLocator("iframe").getByRole("heading");
    await expect(heading).toHaveText("Hello from a model");
    await expect(guest.getByRole("link", { name: "Edit" })).toHaveCount(0);
    const second = await publish(page, account, "export default () => <h1>Second version</h1>", options, first);
    const updated = await guest.reload();
    expect(updated!.headers()["cache-control"]).toContain("no-store");
    await expect(heading).toHaveText("Second version");
    await publish(page, account, hello, { ...options, visibility: "private" }, second);
    expect((await guest.reload())!.status()).toBe(404);
  } finally {
    await guest.close();
  }
});

test("pages without a saved avatar use the Models mark, and tab avatars have thicker borders", async ({ page }) => {
  const { url } = await publish(page, await session(page, "favicon"), hello);
  await page.goto(url);
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute("href", "/favicon.svg");
  expect((await page.request.get("/favicon.svg")).headers()["content-type"]).toContain("image/svg+xml");

  const border = (variant: string) => page.evaluate(async src => {
    const svg = new DOMParser().parseFromString(await (await fetch(src)).text(), "image/svg+xml");
    return Number(svg.querySelector("path")?.getAttribute("stroke-width"));
  }, "/avatars/TX/honey/Happy/Cowboy/" + variant);
  const header = await border("header.svg");
  expect(header).toBeGreaterThan(0);
  expect(await border("tab.svg")).toBeGreaterThan(header);
  expect((await page.request.get("/avatars/TX/unknown/Happy/Cowboy/tab.svg")).status()).toBe(400);
});

test("lite pages render and focus without loading WebGL", async ({ page }) => {
  const { url } = await publish(page, await session(page, "lite_viewer"), example("swingometer"));
  const gpu: string[] = [];
  page.on("request", request => {
    if (/\/(DeckRenderer|webgl)-/.test(request.url())) gpu.push(request.url());
  });
  await page.goto(url + "?other=1&lite");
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
  expect(gpu).toEqual([]);
});

test("a published model follows live quotes until a reader sets the weight", async ({ page, browser, baseURL }) => {
  const token = "12345678901234567890123456789";
  const { url } = await publish(page, await session(page, "weight"), `// @market forecast polymarket ${token}
import { useState } from "react";
import { useMarket } from "@models/ui";
export default function Model() {
  const quote = useMarket("forecast");
  const [manual, setManual] = useState<number>();
  const weight = manual ?? quote?.midpoint ?? 0.5;
  return <main>
    <h1>Weight {Math.round(weight * 100)}%</h1>
    <p>{quote?.status} {quote?.midpoint}</p>
    <button onClick={() => setManual(1)}>Set weight</button>
    <button onClick={() => setManual(undefined)}>Follow market</button>
  </main>;
}`, { visibility: "unlisted" });
  let ask = 0.5;
  // Intercept only the host quote endpoint.
  await page.route("**/api/v1/markets/input", async route => {
    expect(route.request().postDataJSON()).toEqual({ polymarket: token });
    await route.fulfill({ json: [{ provider: "polymarket", id: token, bid: 0.3, ask, checkedAt: Date.now(), unavailable: false }] });
  });
  await page.clock.install();
  await page.goto(url);
  const frame = page.frameLocator("iframe:visible");
  const weight = frame.getByRole("heading");
  await expect(weight).toHaveText("Weight 40%");
  await frame.getByRole("button", { name: "Set weight" }).click();
  await expect(weight).toHaveText("Weight 100%");
  ask = 0.9;
  await page.clock.fastForward(61_000);
  await expect(frame.getByText("live 0.6")).toBeVisible();
  await expect(weight).toHaveText("Weight 100%");
  await frame.getByRole("button", { name: "Follow market" }).click();
  await expect(weight).toHaveText("Weight 60%");
  const reader = await browser.newPage({ baseURL });
  try {
    await reader.goto(url);
    const anonymous = reader.frameLocator("iframe:visible");
    await expect(anonymous.getByText("sign-in")).toBeVisible();
    await expect(anonymous.getByRole("heading")).toHaveText("Weight 50%");
  } finally {
    await reader.close();
  }
});

test("the published county model shows historical comparisons", async ({ page }) => {
  const { url } = await publish(page, await session(page, "preview_counties"), example("counties"));
  const frame = page.frameLocator("iframe:visible");
  await page.goto(url);
  await expect(frame.getByRole("region", { name: "County margin 2024" })).toBeVisible();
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
  const { url } = await publish(page, await session(page, "election_swing"), example("elections"));
  const headers = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/data/elections.csv", route => route.fulfill({ status: 404, headers }));
  await page.goto(url);
  const frame = page.frameLocator("iframe:visible");
  await expect(frame.getByText(/Presidential sample only/)).toBeVisible();
  await page.route("**/data/elections.csv", route => route.fulfill({ body: csv, headers }));
  await page.goto(url);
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
  const { url } = await publish(page, await session(page, "election_geography"), example("elections"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url + "?lite");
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

test("public presidential tables preview and download on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/datasets");
  for (const [year, rows] of [[2024, "3,144"], [2020, "3,104"], [2016, "3,104"]] as const) {
    const title = year + " US presidential election by county";
    const card = page.getByRole("article").filter({ hasText: title });
    await card.getByRole("link").click();
    const panel = page.locator("#published-table");
    await expect(panel.locator("tbody tr")).not.toHaveCount(0);
    await expect(panel).toContainText(rows);
    const href = await panel.getByRole("link", { name: "Download", exact: true }).getAttribute("href");
    const bytes = await (await page.request.get(href!)).body();
    expect(bytes.subarray(0, 6).toString()).toBe("ARROW1");
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto("/datasets");
  }
  const listing = await (await page.request.get("/datasets.md")).text();
  expect(listing).toContain("datasets/USPres2024Co@1");
  expect(listing).toContain("datasets/USHousePlans@1");
  expect(listing).not.toContain("elections.csv");
});
