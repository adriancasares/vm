// Capture previews of the public content on the local host, for the library prototype.
// Start `pnpm --filter web dev`, then run `node scripts/capture-previews.mjs` from apps/web.
// Set ACCOUNT=dev to include that local account's private and unlisted releases.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { cardPreview, smallPreview } from "./resize-preview.mjs";

const origin = process.env.ORIGIN ?? "http://localhost:2700";
const folder = new URL("../.wrangler/previews/", import.meta.url);
await mkdir(folder, { recursive: true });
// A notebook page and a full card, each at 1x and 2x. The capture covers anything larger.
const widths = [230, 350, 460, 700];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 1.5 });
context.setDefaultTimeout(6_000);
// Notebook pages have no lite option. Ask every sandbox for SVG maps, so borders
// look the same everywhere and no capture depends on WebGL.
await context.addInitScript(() => {
  if (window === window.top) return;
  const options = new URLSearchParams(location.hash.slice(1));
  if (!options.has("lite")) { options.set("lite", ""); location.hash = options; }
});

/** Capture the largest drawing in the sandbox. Headings and controls are left out. */
async function drawing(page, id) {
  const frame = page.frameLocator("iframe[title='Model preview']:visible");
  await frame.locator("svg, canvas").first().waitFor();
  await page.waitForTimeout(1500); // Let shapes, fonts and transitions settle.
  const all = frame.locator("svg, canvas");
  const boxes = await Promise.all((await all.all()).map(async node => ({ node, box: await node.boundingBox() })));
  const best = boxes.filter(b => b.box).sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0];
  if (!best || best.box.width < 200 || best.box.height < 100) throw Error("No chart or map found");
  // Fractional edges can catch a sliver of whatever sits next to the drawing.
  const { x, y, width, height } = best.box;
  const png = await page.screenshot({ animations: "disabled",
    clip: { x: x + 2, y: y + 2, width: width - 4, height: height - 4 } });
  await writeFile(new URL(id + ".png", folder), png);
  await writeFile(new URL(id + "-small.png", folder), await smallPreview(page, png));
  const url = name => "/__previews/" + name + ".png?v=" + Date.now();
  const sizes = [];
  for (const w of widths.filter(w => w < png.readUInt32BE(16))) {
    await writeFile(new URL(id + "-" + w + ".png", folder), await cardPreview(page, png, w));
    sizes.push(url(id + "-" + w) + " " + w + "w");
  }
  sizes.push(url(id) + " " + png.readUInt32BE(16) + "w");
  return { image: url(id), sizes: sizes.join(", "), small: url(id + "-small") };
}

async function firstRows(page) {
  const table = page.locator(".read-table table").first();
  await table.waitFor();
  return table.evaluate(node => {
    const cells = row => [...row.cells].slice(0, 5).map(c => c.textContent.trim().slice(0, 40));
    return { columns: cells(node.tHead.rows[0]), rows: [...node.tBodies[0].rows].slice(0, 7).map(cells) };
  });
}

async function notebook(page) {
  const text = await page.evaluate(() => [...document.querySelectorAll(".notebook-editor p")]
    .filter(p => !p.closest(".read-table, details, [role=alert], .nb-frame"))
    .map(p => p.textContent.trim()).find(t => t.length > 30)?.slice(0, 400));
  const table = await firstRows(page).catch(() => undefined);
  return { text, table };
}

async function capture(page, kind, key) {
  if (kind === "notebook") return notebook(page);
  if (kind === "dataset") return { table: await firstRows(page) };
  // Sibling URLs include the release ID and sometimes a query. Keep filenames
  // stable and within the dev server's twelve-character image allowlist.
  const id = key.startsWith("/") ? createHash("sha256").update(key).digest("hex").slice(0, 12) : key;
  return drawing(page, id);
}

// Opening a page would otherwise count as a view and reorder recent work.
await context.route("**/api/v1/library", route => route.abort());
const account = process.env.ACCOUNT;
if (account) {
  const response = await context.request.post(origin + "/api/dev/sign-in",
    { data: { userId: account }, headers: { origin } });
  if (!response.ok()) throw Error("Couldn’t sign in as " + account);
}

const list = await context.newPage();
await list.goto(origin + "/", { waitUntil: "networkidle" });
const cards = list.locator(".content-grid .content-item");
const more = list.getByRole("button", { name: "Show more" });
// Stop if a click adds nothing, e.g. when the page failed to hydrate.
for (let shown = 0; shown < await cards.count() && await more.isVisible();) {
  shown = await cards.count();
  await more.click();
}
const all = await cards.evaluateAll(nodes =>
  nodes.map(n => ({ kind: n.dataset.kind, path: n.querySelector("a").getAttribute("href") })));
if (account) {
  await list.goto(origin + "/library", { waitUntil: "networkidle" });
  const own = await list.locator(".outputs a").evaluateAll(nodes =>
    nodes.map(n => ({ kind: n.title.split(" ")[1], path: n.getAttribute("href") })));
  all.unshift(...own.filter(o => !all.some(i => i.path === o.path)));
}
await list.close();
// Every notebook and dataset, and the newest artifacts. Set LIMIT for more.
const limit = Number(process.env.LIMIT ?? 48);
const items = [...all.filter(i => i.kind !== "artifact"), ...all.filter(i => i.kind === "artifact").slice(0, limit)];
console.log(all.length + " items, capturing " + items.length);

const captures = {};
const queue = [...items];
await Promise.all(Array.from({ length: 6 }, async () => {
  const page = await context.newPage();
  for (let item; (item = queue.shift());) {
    const id = item.path.slice(-12);
    const pages = [item];
    for (const { kind, path } of pages) {
      try {
        await page.goto(origin + path);
        if (path === item.path) {
          // Discover siblings just once, even if the primary drawing fails.
          const links = await page.locator("#viewer-pages a[data-kind=artifact], #viewer-pages a[data-kind=dataset]")
            .evaluateAll(nodes => nodes.map(a => ({ kind: a.dataset.kind, path: a.getAttribute("href") })));
          pages.push(...links.filter(link => link.path !== item.path));
        }
        const key = path === item.path ? id : path;
        captures[key] = await capture(page, kind, key);
        // The last successful chart is usually the notebook's conclusion.
        if (item.kind === "notebook" && kind === "artifact" && captures[id]) {
          captures[id] = { text: captures[id].text, ...captures[key] };
        }
        console.log("✓", kind, path);
      } catch (e) { console.log("✗", kind, path, "·", e.message.split("\n")[0]); }
    }
  }
}));
await writeFile(new URL("manifest.json", folder), JSON.stringify(captures, null, 2));
await context.request.post(origin + "/__previews/reload");
await browser.close();
console.log(Object.keys(captures).length + " pages captured");
