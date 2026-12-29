import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { hello, publish, session } from "./browser";

const binary = fileURLToPath(new URL("../../../packages/cli/votermodels", import.meta.url));
// The .bin wrapper would leave its child running after kill().
const bun = fileURLToPath(new URL("../../../packages/cli/node_modules/bun/bin/bun.exe", import.meta.url));
const example = new URL("../../../examples/notebooks/texas-swing/", import.meta.url);

// Exercise a real terminal lease and paired HTTP server without touching a
// developer's running daemon, browser grants or cached notebook IDs.
// Older services can grant only some permissions, so the page still handles that.
async function start(page: Page, dir: string, access?: { canEdit?: boolean; canRun?: boolean; canPublish?: boolean }) {
  // First launch of a newly compiled binary can take longer than the
  // daemon's two-second wait for a registration on macOS.
  expect(execFileSync(binary, ["open", "--help"], { encoding: "utf8" })).toContain("--read-only");
  const home = mkdtempSync(join(tmpdir(), "nb-"));
  const folder = join(home, ".models", "preview");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const env = { ...process.env, MODELS_ORIGIN: "http://localhost:2700" };
  const daemon = spawn(bun, ["-e", `
    import { serve } from "./bun/cli.ts";
    import { listen } from "./bun/daemon.ts";
    const projects = [];
    const http = serve(projects, 0);
    listen(projects, () => http.stop(true), process.env.TEST_SOCKET)
      .on("listening", () => process.stdout.write(String(http.port)));
  `], { cwd: new URL("../../../packages/cli/", import.meta.url),
    env: { ...env, TEST_SOCKET: join(folder, "models-47834.sock") }, stdio: ["ignore", "pipe", "inherit"] });
  const [data] = await once(daemon.stdout, "data");
  const port = Number(data.toString().trim());
  expect(port).toBeGreaterThan(0);
  await page.addInitScript(port => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => fetch(typeof input === "string"
      ? input.replace("http://127.0.0.1:47834/", "http://127.0.0.1:" + port + "/") : input, init);
  }, port);
  const cli = access ? spawn(bun, ["-e", `
    import { register } from "./bun/daemon.ts";
    import { listingLines, plain } from "./bun/output.ts";
    await register(JSON.parse(process.env.TEST_REQUEST), message => {
      if (message.event === "ready") console.log(listingLines(message.listing, plain).join("\\n"));
      if (message.event === "pairing") process.stderr.write("Pairing code  " + message.code + "\\n");
    });
  `], { cwd: new URL("../../../packages/cli/", import.meta.url),
    env: { ...env, HOME: home, TEST_REQUEST: JSON.stringify({ entry: dir, ...access }) }, stdio: ["ignore", "pipe", "pipe"] })
    : spawn(binary, ["open", dir, "--trust"], { env: { ...env, HOME: home }, stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(cli, "exit");
  const stop = async () => {
    if (!cli.killed) cli.kill();
    await exited;
    if (!daemon.killed) daemon.kill();
    rmSync(home, { recursive: true, force: true });
  };
  for await (const line of createInterface({ input: cli.stdout })) {
    if (line.trim().startsWith(env.MODELS_ORIGIN + "/")) return { preview: line.trim(), cli, stop };
  }
  await stop();
  throw Error("CLI did not print a notebook URL");
}

test("local editing saves Markdown and linked code, reloads clean drafts and protects conflicting edits", async ({ page }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI first");
  const dir = mkdtempSync(join(tmpdir(), "models-edit-"));
  const entry = join(dir, "study.notebook.md");
  const sql = join(dir, "rows.sql");
  writeFileSync(entry, ['+++', 'title = "Local study"', '+++', '', 'Notes [coverage](/docs/data-availability) today', '',
    '```sql id="rows" src="./rows.sql"', '```', '', '```tsx id="view"', 'export default () => <p>Ready</p>', '```'].join("\n"));
  writeFileSync(sql, "select 1 as n");
  const { preview, stop } = await start(page, dir, { canEdit: true });
  const hostWrites: string[] = [];
  page.on("request", req => {
    if (new URL(req.url()).port === "2700" && req.method() !== "GET") hostWrites.push(req.url());
  });
  try {
    // Old pairing links retain their single-use fragment through the redirect.
    expect(preview).toContain("/notebook/local/");
    await page.goto(preview.replace("/notebook/local/", "/preview/"));
    await expect(page).toHaveURL(preview.split("#")[0]);
    const title = page.getByLabel("Notebook title");
    await expect(title).toHaveValue("Local study");
    const badge = page.locator(".viewer-bar .local-indicator");
    await expect(badge).toHaveText("Local dev");
    await expect(page.locator(".viewer-actions .nb-saved")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Run all" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await expect(page.frameLocator("iframe").getByText("Ready")).toBeVisible();
    await page.locator(".tiptap > p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" changed");
    await title.fill("Updated");
    await page.getByLabel("view code").fill("export default () => <p>Updated view</p>");
    await expect(page.frameLocator("iframe").getByText("Updated view")).toBeVisible();
    await expect.poll(() => readFileSync(entry, "utf8")).toContain("Updated view");
    expect(readFileSync(entry, "utf8")).toContain("Notes [coverage](/docs/data-availability) today changed");
    const code = page.getByLabel("rows code");
    await page.route(url => url.pathname === "/edit", route => route.fulfill({
      status: 503, json: { error: "Temporary save error" },
    }), { times: 1 });
    await code.fill("select 2 as n");
    await expect(badge).toHaveText("Local dev");
    await code.press("ControlOrMeta+s");
    await expect(badge).toHaveText("Retry save");
    await badge.click();
    await expect.poll(() => readFileSync(sql, "utf8")).toBe("select 2 as n");
    await expect(badge).toHaveText("Local dev");
    await page.reload();
    await expect(title).toHaveValue("Updated");
    await expect(code).toHaveText("select 2 as n");
    writeFileSync(sql, "select 3 as n");
    await expect(code).toHaveText("select 3 as n");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Notebook files" }).click();
    await page.getByRole("button", { name: "rows.sql", exact: true }).click();
    const file = page.getByLabel("rows.sql", { exact: true }).locator(".cm-content");
    await file.fill("select 4 as n");
    await expect(code).toHaveText("select 4 as n");
    writeFileSync(sql, "select 5 as n");
    await file.press("ControlOrMeta+s");
    const reload = page.getByRole("button", { name: "Reload from disk" });
    await expect(reload).toBeVisible();
    await expect(badge).toHaveText("Not saved");
    await expect(code).toHaveText("select 4 as n");
    expect(readFileSync(sql, "utf8")).toBe("select 5 as n");
    page.once("dialog", d => d.accept());
    await reload.click();
    await expect(code).toHaveText("select 5 as n");
    expect(hostWrites).toEqual([]);
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

const python = `import pandas as pd
from sklearn.cluster import KMeans

# Group counties by their change in margin
def cluster(table, n=6):
    frame = table.to_pandas()
    if frame.empty:
        return None
    return KMeans(n_clusters=n, random_state=42).fit(frame)
`;
const tsx = `import { useState } from "react";

export default function View() {
  const [count, setCount] = useState<number>(0);
  return <button className="count" onClick={() => setCount(count + 1)}>{count}</button>;
}`;

for (const colorScheme of ["light", "dark"] as const) {
  test("code uses VS Code colors, shortcuts and suggestions in " + colorScheme + " mode", async ({ page }, info) => {
    test.skip(!existsSync(binary), "Build the Bun CLI first");
    await page.emulateMedia({ colorScheme });
    const dir = mkdtempSync(join(tmpdir(), "models-code-"));
    writeFileSync(join(dir, "cluster.py"), python);
    writeFileSync(join(dir, "demo.notebook.md"),
      '# Code\n\n```sql id="close"\nSELECT id, count(*) AS total -- rows\nFROM votes WHERE margin < 0.5 AND state = \'PA\'\n```\n\n' +
      '```tsx id="chart"\n' + tsx + '\n```\n\n```python id="groups" src="./cluster.py"\n```\n');
    const { preview, stop } = await start(page, dir, { canEdit: true });
    try {
      await page.goto(preview);
      const sql = page.getByLabel("close code", { exact: true });
      const token = (text: string) => sql.locator(".cm-line span").filter({ hasText: new RegExp("^" + text + "$") }).first();
      await expect(token("SELECT")).toHaveCSS("color", colorScheme === "light" ? "rgb(0, 0, 255)" : "rgb(86, 156, 214)");
      await expect(token("state")).toHaveCount(0);
      const imports = page.getByLabel("groups code", { exact: true }).locator(".cm-line span").getByText("from", { exact: true });
      await expect(imports).toHaveCSS("color", colorScheme === "light" ? "rgb(175, 0, 219)" : "rgb(197, 134, 192)");
      await page.screenshot({ path: info.outputPath("cells.png") });

      // Suggestions float outside the cell. Enter accepts one.
      await sql.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("SELECT 1 UNIO");
      const suggestions = page.locator("body > .cm-tooltip, body > div > .cm-tooltip-autocomplete");
      await expect(suggestions.getByRole("option", { name: "UNION" })).toBeInViewport();
      await page.screenshot({ path: info.outputPath("suggestions.png") });
      await page.waitForTimeout(100); // CodeMirror ignores Enter just after the list opens.
      await page.keyboard.press("Enter");
      await expect(sql).toHaveText("SELECT 1 UNION");

      // Cmd/Ctrl + F in a cell stays with the browser.
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.locator(".cm-search")).toHaveCount(0);

      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("button", { name: "Notebook files" }).click();
      await page.getByRole("button", { name: "cluster.py", exact: true }).click();
      const file = page.getByRole("textbox", { name: "cluster.py", exact: true });
      await file.locator(".cm-line").nth(5).click();
      await page.screenshot({ path: info.outputPath("file.png") });

      // Add the next match to the selection and edit both, then comment a line.
      await file.fill("total = 1\ntotal = 2");
      await file.locator(".cm-line").first().getByText("total").dblclick();
      await page.keyboard.press("ControlOrMeta+d");
      await page.keyboard.type("votes");
      await expect(file.locator(".cm-line")).toHaveText(["votes = 1", "votes = 2"]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.press("ControlOrMeta+/");
      await expect(file.locator(".cm-line")).toHaveText(["votes = 1", "# votes = 2"]);
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.locator(".cm-search")).toBeVisible();
      await page.screenshot({ path: info.outputPath("find.png") });
    } finally {
      await stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("input blocks import a release, keep its pinned version and declare a domain", async ({ page }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI first");
  const dir = mkdtempSync(join(tmpdir(), "models-inputs-"));
  const entry = join(dir, "demo.notebook.md");
  writeFileSync(entry, "Notes\n");
  const dataset = { id: "Abcdef123456", kind: "dataset", title: "County counts", version: 3 };
  await page.route("**/api/v1/publications/" + dataset.id, route => route.fulfill({
    json: { ...dataset, primary: "counts", tables: ["counts"] },
  }));
  const { preview, stop } = await start(page, dir, { canEdit: true });
  try {
    await page.goto(preview);
    await page.locator(".tiptap > p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/input");
    await page.keyboard.press("Enter");
    await page.getByLabel("Search published datasets").fill(new URL("/p/" + dataset.id, page.url()).href);
    await page.getByRole("option", { name: "County counts" }).click();
    await page.getByLabel("Input name").fill("counts");
    const apply = page.getByRole("button", { name: "Apply input" });
    await apply.click();
    await expect.poll(() => readFileSync(entry, "utf8")).toContain('id="counts" ref="datasets/Abcdef123456@3"');
    const counts = page.getByRole("region", { name: "Input counts" });
    await expect(counts.locator(".nd-input-summary")).toContainText("Pinned v3");
    await counts.getByRole("button", { name: "Change" }).click();
    const search = page.getByRole("combobox", { name: "Search published datasets" });
    await search.fill("/m/returns.y2020-USPres2024Co?view=dataset");
    await expect(page.getByRole("option").first()).toContainText("returns.y2020");
    await expect(page.getByRole("option", { name: /units/ })).toBeVisible();
    await search.fill("datasets/USPres2024Co@1/returns.y2020");
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.getByRole("option", { name: /returns.y2020/ }).click();
    await apply.click();
    await expect.poll(() => readFileSync(entry, "utf8")).toContain('id="counts" ref="datasets/USPres2024Co@1/returns.y2020"');
    await expect(counts.locator(".nd-input-summary")).toContainText("Pinned v1");
    await expect(counts.getByRole("link", { name: "Open dataset" })).toHaveAttribute("href", "/m/returns.y2020-USPres2024Co?view=dataset&version=1");
    await counts.hover();
    await page.getByRole("button", { name: /^Insert after block/ }).last().click();
    await page.getByRole("menuitem", { name: "Input", exact: true }).click();
    const kind = page.getByRole("region", { name: /^Input data/ }).getByRole("combobox", { name: "Input type" });
    await kind.click();
    await expect(page.getByRole("option")).toHaveText([/^Published dataset/, /^Allowed domain/]);
    await page.getByRole("option", { name: "Allowed domain" }).click();
    await page.getByLabel("Domain", { exact: true }).fill("api.census.gov");
    await apply.click();
    await expect.poll(() => readFileSync(entry, "utf8")).toContain('domain="api.census.gov"');
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("moving local prose keeps the interactive artifact until its table changes", async ({ page }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI first");
  const dir = mkdtempSync(join(tmpdir(), "models-prose-"));
  const entry = join(dir, "study.notebook.md");
  const data = join(dir, "votes.json");
  const rows = (last: number) => JSON.stringify([1, 2, 3, 4, 5, last].map(n => ({ n })));
  writeFileSync(data, rows(6));
  writeFileSync(entry, [
    "First paragraph", "", "Second paragraph", "",
    '```input id="votes" ref="local/votes.json"', '```', "",
    '```tsx id="view" inputs=["votes"]',
    'import { useState } from "react";',
    'import { selectedTable } from "@models/data";',
    'const table = await selectedTable();',
    'export default function View() {',
    '  const [selected, setSelected] = useState(false);',
    '  return <button onClick={() => setSelected(true)}>{table.rows[5].n} votes{selected && " selected"}</button>;',
    '}', '```',
  ].join("\n"));
  const { preview, stop } = await start(page, dir);
  try {
    await page.goto(preview);
    const button = page.frameLocator("iframe").getByRole("button");
    await button.click();
    await expect(button).toHaveText("6 votes selected");
    await page.locator(".tiptap > p").first().click();
    await page.keyboard.press("Alt+Shift+ArrowDown");
    await expect.poll(() => readFileSync(entry, "utf8")).toMatch(/Second paragraph.*First paragraph/s);
    // Wait for the first input poll after autosave, including on older CLIs.
    await page.waitForResponse(res => new URL(res.url()).searchParams.get("path")?.endsWith("/votes") === true);
    await page.getByRole("button", { name: "View data", exact: true }).click();
    await expect(page.locator(".nb-preview").getByRole("cell", { name: "6" })).toBeVisible();
    await page.getByRole("button", { name: "Back to results", exact: true }).click();
    await expect(button).toHaveText("6 votes selected");
    writeFileSync(entry, "External note\n\n" + readFileSync(entry, "utf8"));
    await expect(page.locator(".tiptap")).toContainText("External note");
    await expect(button).toHaveText("6 votes selected");
    writeFileSync(data, rows(7));
    await expect(button).toHaveText("7 votes");
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local Run saves the current edit and displays the CLI result", async ({ page }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI first");
  const dir = mkdtempSync(join(tmpdir(), "models-run-"));
  const entry = join(dir, "study.notebook.md");
  writeFileSync(entry, '```sql id="rows"\nselect 1 as n\n```');
  const { preview, stop } = await start(page, dir);
  try {
    await page.goto(preview);
    const bar = page.locator(".viewer-bar");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(bar).toHaveCSS("color-scheme", "dark");
    await expect(bar).toHaveCSS("background-color", "rgb(32, 35, 38)");
    await expect(page.locator(".nb-page")).toHaveCSS("color-scheme", "light dark");
    await expect(bar.getByText("Local dev", { exact: true })).toBeVisible();
    await expect(bar).not.toContainText(/Saved locally|Saving…/);
    await expect(bar.getByRole("button", { name: "Run all" })).toHaveClass(/viewer-secondary/);
    await expect(bar.getByRole("button", { name: "Publish" })).toHaveClass(/primary/);
    await expect(bar.getByRole("button", { name: "Notebook files" })).toBeHidden();
    await page.getByLabel("rows code").fill("select 42 as n");
    page.once("dialog", d => d.accept());
    await bar.getByRole("button", { name: "Run all", exact: true }).click();
    await expect(page.locator(".nb-preview").getByRole("cell", { name: "42" })).toBeVisible();
    const panel = page.locator(".nb-preview");
    await expect(panel.locator(".local-stats")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("local-toolbar.png"), animations: "disabled" });
    await panel.getByRole("button", { name: "Run details" }).click();
    await expect(panel.locator("time")).toBeVisible();
    expect(readFileSync(entry, "utf8")).toContain("select 42 as n");
    await page.getByLabel("Notebook title").fill("Published study");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("Select a page");
    await dialog.getByRole("button", { name: "Create a new page" }).click();
    await expect(dialog).toHaveAccessibleName("Choose how to share");
    await expect(dialog.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog).toHaveAccessibleName("Select a page");
    await dialog.getByRole("button", { name: "Create a new page" }).click();
    await expect(dialog.getByLabel("Page title", { exact: true })).toHaveValue("Published study");
    await expect(dialog.getByRole("radio", { name: "Private" })).toBeChecked();
    expect(readFileSync(entry, "utf8")).toContain("Published study");
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

async function checkReader(page: Page) {
  const sql = page.getByRole("region", { name: "counties", exact: true });
  const code = sql.locator(".cm-content");
  await expect(code).toHaveAttribute("aria-readonly", "true");
  await expect(code).toHaveAttribute("contenteditable", "false");
  await expect(code.locator(".cm-line span").first()).toHaveText("SELECT");
  await expect(sql.locator(".nd-fade")).toBeVisible();
  await sql.getByRole("button", { name: "Expand code for counties" }).click();
  await expect(sql.locator(".nd-fade")).toHaveCount(0);
  await sql.getByRole("button", { name: "Collapse code for counties" }).click();
  await expect(sql.getByRole("table")).toBeVisible();
  const input = page.getByRole("region", { name: "Input units" });
  const toggle = input.getByRole("button", { name: /input units/i });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(input.getByRole("table")).toBeVisible();
  await toggle.click();
  const tsx = page.getByRole("region", { name: "swing", exact: true });
  await tsx.getByRole("button", { name: "Details for swing" }).click();
  await expect(tsx.getByRole("button", { name: "Copy code for swing" })).toBeVisible();
  await tsx.getByRole("button", { name: "Hide code for swing" }).click();
  await expect(tsx.locator(".cm-content")).toBeHidden();
  const viewer = page.getByRole("region", { name: "Content viewer" });
  await expect(page.locator(".nd-cell iframe")).toHaveCount(0);
  await expect(viewer.locator("iframe")).toBeVisible();
  await expect(page.getByRole("separator", { name: "Resize panels" })).toHaveAttribute("aria-valuenow", "67");
  await tsx.getByRole("button", { name: "Details for swing" }).click();
  await tsx.getByRole("button", { name: "Show code for swing" }).click();
  await expect(tsx.locator(".cm-content")).toBeVisible();
  await viewer.getByRole("button", { name: "View data", exact: true }).click();
  await expect(viewer.getByRole("table", { name: "counties results" })).toBeVisible();
  await viewer.getByRole("button", { name: "Back to results", exact: true }).click();
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(viewer.locator(".nd-graph")).toBeVisible();
  await viewer.getByRole("button", { name: "Back to results" }).click();
  await more.click();
  await page.getByRole("button", { name: "Notebook files" }).click();
  await page.locator(".nb-files button").filter({ hasText: "swing.tsx" }).click();
  await expect(viewer.locator(".cm-content")).toHaveAttribute("aria-readonly", "true");
  await viewer.getByRole("button", { name: "Back to results" }).click();
  await expect(viewer.locator("iframe")).toBeVisible();
}

test("verify, publish, update and create a separate release before reading without the CLI", async ({ page, browser }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI with pnpm --filter @models/cli compile first");
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const dir = mkdtempSync(join(tmpdir(), "models-preview-"));
  for (const file of ["weights.notebook.md", "swing.tsx"]) copyFileSync(new URL(file, example), join(dir, file));
  const { preview, stop, cli } = await start(page, dir, { canRun: true, canPublish: true });
  try {
    const link = new URL(preview);
    expect(link.hash).toMatch(/^#pair=/);
    const bare = link.origin + link.pathname;
    let code = "";
    const terminal = createInterface({ input: cli.stderr });
    terminal.on("line", line => {
      const match = /^Pairing code +([0-9]{8})$/.exec(line);
      if (match) code = match[1];
    });
    await page.goto(preview);

    const title = "Which way did Texas counties swing?";
    await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(1);
    await expect(page).toHaveURL(bare);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const request = page.getByRole("button", { name: "Request pairing code" });
    await expect(request).toBeVisible();
    expect(code).toBe("");
    await request.click();
    await expect.poll(() => code.length).toBe(8);
    const input = page.getByLabel("Pairing code", { exact: true });
    const connect = page.getByRole("button", { name: "Connect", exact: true });
    await input.fill(code === "00000000" ? "11111111" : "00000000");
    await connect.click();
    await expect(page.getByRole("alert")).toContainText("Incorrect or expired code");
    await input.fill(code);
    await connect.click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page).toHaveURL(bare);
    await page.reload();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    page.on("dialog", dialog => dialog.accept());
    const more = page.getByRole("button", { name: "More", exact: true });
    await more.click();
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByText("The verification run matched the original results.")).toBeVisible({ timeout: 60000 });
    await expect(page.frameLocator("iframe").first().getByText("R +3.22 pp")).toBeVisible();

    await checkReader(page);
    await page.getByText(/How to edit locally/).click();
    await expect(page.locator(".reader-info details")).toContainText("--read-only");
    await page.getByText(/How to edit locally/).click();
    // Hold the full table until the user has searched the initial five rows.
    const search = page.locator(".nb-preview").getByRole("searchbox", { name: "Search rows" });
    let releaseRows!: () => void;
    const waiting = new Promise<void>(resolve => { releaseRows = resolve; });
    await page.route(url => url.pathname === "/artifact" && url.searchParams.get("path") === link.pathname.replace("/notebook/local/", "/preview/") + "/counties",
      async route => { await waiting; await route.continue(); }, { times: 1 });
    await page.getByRole("button", { name: "Open results for counties in side panel" }).click();
    try {
      await search.fill("Harris County");
      await expect(page.locator(".nb-preview tbody tr")).toHaveCount(0);
    } finally { releaseRows(); }
    await expect(page.locator(".nb-preview").getByRole("cell", { name: "Harris County", exact: true })).toBeVisible();
    await expect(search).toHaveValue("Harris County");
    await page.keyboard.press("Escape");
    await expect(page.locator(".nb-preview")).toHaveCount(0);
    await page.getByRole("button", { name: "Show swing", exact: true }).click();
    await expect(page.locator(".nb-preview iframe")).toBeVisible();

    const user = "cli-" + Date.now();
    await more.click();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByLabel("Local user ID").fill(user);
    await page.getByRole("button", { name: "Sign in locally" }).click();
    await more.click();
    await expect(page.getByText(user, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(bare);

    const dialog = page.getByRole("dialog");
    const settings = dialog.getByRole("button", { name: "Sharing settings" });
    const review = dialog.getByRole("button", { name: "Review", exact: true });
    const back = dialog.getByRole("button", { name: "Back" });
    const apply = dialog.getByRole("button", { name: "Apply changes" });
    const uploads: string[] = [];
    page.on("request", req => {
      if (new URL(req.url()).pathname.startsWith("/api/v1/cli/") && req.method() !== "GET") uploads.push(req.url());
    });
    let firstAvatar: string | null = null;
    const dialogSize = () => dialog.evaluate(el => [el.clientWidth, el.clientHeight]);
    async function publish(version: number, separate = false) {
      uploads.length = 0;
      await page.locator(".viewer-bar").getByRole("button", { name: "Publish" }).click();
      const progress = dialog.getByRole("progressbar");
      await expect(progress).toHaveAttribute("aria-valuemax", "3");
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      await expect(progress).toHaveText("");
      await expect(dialog).toHaveAccessibleName("Select a page");
      const size = await dialogSize();
      expect(Math.max(...size)).toBeLessThanOrEqual(544);
      expect(await dialog.evaluate(el => getComputedStyle(el).transformOrigin))
        .toBe(await dialog.evaluate(el => (el as HTMLElement).offsetWidth / 2 + "px " + (el as HTMLElement).offsetHeight / 2 + "px"));
      const headingOffset = () => dialog.getByRole("heading").evaluate(node => {
        const el = node as HTMLElement;
        return el.offsetTop + (el.offsetParent === el.parentElement ? el.parentElement!.offsetTop : 0);
      });
      const top = await headingOffset();
      expect(top).toBeLessThan(80);
      if (version === 1) {
        await dialog.getByRole("button", { name: "Create a new page" }).click();
        await expect(dialog).toHaveAccessibleName("Choose how to share");
        await expect(progress).toHaveAttribute("aria-valuenow", "2");
        await expect(dialog.getByRole("radio", { name: "Private" })).toBeChecked();
        await expect(dialog.getByRole("checkbox", { name: /full notebook/ })).toBeChecked();
        await expect(dialog.getByRole("button", { name: /Publish/ })).toHaveCount(0);
        await review.click();
        await expect(settings).toHaveCount(0);
      } else {
        const previous = dialog.getByRole("button", { name: /Full notebook Verified locally/ });
        await expect(previous.locator("strong")).toHaveText(title);
        await expect(previous.locator(".pub-badge")).toHaveText("Private");
        await expect(previous.locator("img")).toHaveAttribute("src", firstAvatar!);
        await expect(previous).not.toContainText(new URL(bare).origin);
        await page.screenshot({ path: test.info().outputPath("destination.png"), animations: "disabled" });
        await previous.click();
      }
      const confirmStep = version === 2 ? "2" : "3";
      const heading = version === 2 ? "Update this page?" : "Create this page?";
      await expect(progress).toHaveAttribute("aria-valuenow", confirmStep);
      await expect(dialog).toHaveAccessibleName(heading);
      await expect(dialog.locator(".pub-summary .pub-badge")).toHaveText("Private");
      await expect(dialog.getByRole("button", { name: "Publish privately" })).toBeEnabled();
      await expect(dialog.locator("header").getByRole("button", { name: "Back" })).toBeVisible();

      if (version === 2) {
        await settings.click();
        await dialog.getByLabel("Page title", { exact: true }).fill("Discard this title");
        await dialog.getByRole("radio", { name: "Public" }).check();
        await back.click();
        await expect(dialog.locator(".pub-summary strong")).toHaveText(title);
        await expect(dialog.getByRole("button", { name: "Publish privately" })).toBeEnabled();
        await settings.click();
        await expect(dialog).toHaveAccessibleName("Choose how to share");
        await expect(progress).toHaveAttribute("aria-valuenow", "2");
        await expect(dialog.getByRole("combobox")).toHaveCount(0);
        expect(await headingOffset()).toBe(top);
        expect(await dialogSize()).toEqual(size);
        await expect(dialog.locator(".pub-field-label")).toContainText(user);
        const include = dialog.getByRole("checkbox", { name: /full notebook/ });
        const heart = dialog.locator(".pub-mode > div > svg");
        await expect(heart).toHaveCSS("opacity", "1");
        expect(await heart.evaluate(el => el.getAnimations().length)).toBe(0);
        await expect(dialog.getByRole("radio", { name: "Private" })).toBeChecked();
        await expect(include).toBeChecked();
        await dialog.getByRole("radio", { name: "Unlisted" }).check();
        await page.screenshot({ path: test.info().outputPath("settings.png"), animations: "disabled" });
        const subtitle = await dialog.locator("#pub-scope").innerText();
        await include.uncheck();
        await expect(heart).toHaveCSS("opacity", "0");
        await expect(dialog.locator("#pub-scope")).toHaveText(subtitle);
        await apply.click();
        await expect(dialog.getByRole("group", { name: "Files and tables" })).toContainText("Deleted from this page");
        await expect(dialog.locator(".pub-included")).toHaveText(/You’ll make 4 file changes and publish a \d+ KB page\./);
        await expect(dialog.locator('[data-status="Changed"]')).toHaveCSS("font-weight", "400");
        await expect(dialog.getByRole("group", { name: "Files and tables" })).toContainText("Changed");
        const statuses = await dialog.locator(".pub-files em").allTextContents();
        expect(statuses.indexOf("Unchanged")).toBeGreaterThan(statuses.lastIndexOf("Deleted from this page"));
        await expect(dialog.locator(".pub-summary .pub-meta")).toContainText("Full notebook → Results only");
        await page.screenshot({ path: test.info().outputPath("changes.png"), animations: "disabled" });
        await settings.click();
        await expect(dialog.getByRole("radio", { name: "Unlisted" })).toBeChecked();
        await include.check();
        await expect(heart).toHaveCSS("opacity", "1");
        await apply.click();
      } else if (separate) {
        await back.click();
        await expect(progress).toHaveAttribute("aria-valuenow", "2");
        const name = dialog.getByLabel("Page title", { exact: true });
        await name.fill("");
        await expect(review).toBeDisabled();
        const longTitle = "Texas · " + "A".repeat(180);
        await name.fill(longTitle);
        await dialog.getByRole("radio", { name: "Public" }).check();
        await review.click();
        await expect(dialog.getByRole("button", { name: "Publish publicly" })).toBeEnabled();
        await back.click();
        await expect(name).toHaveValue(longTitle);
        await expect(dialog.getByRole("radio", { name: "Public" })).toBeChecked();
        await dialog.getByRole("radio", { name: "Private" }).check();
        await review.click();
      }
      await expect(progress).toHaveAttribute("aria-valuenow", confirmStep);
      await expect(dialog).toHaveAccessibleName(heading);
      await expect.poll(headingOffset).toBe(top);
      const table = dialog.getByRole("button", { name: /units/ });
      await expect(dialog.getByRole("group", { name: "Page preview" }).getByText("Verified locally")).toBeVisible();
      expect(await dialogSize()).toEqual(size);
      await expect(dialog.getByRole("tab")).toHaveCount(0);
      await expect(dialog.locator("h2 + .pub-included")).toContainText("KB");
      await expect(dialog.locator("details, input[type=checkbox]")).toHaveCount(0);
      const confirm = dialog.getByRole("button", { name: version === 2 ? "Publish unlisted" : "Publish privately" });
      await expect(confirm).toBeEnabled();
      if (version === 2) {
        await expect(dialog.locator(".pub-included")).toHaveText(/You’ll publish a \d+ KB page with no file changes\./);
        await expect(dialog.locator(".pub-summary .pub-badge")).toHaveText("Private → Unlisted");
        await expect(dialog.locator(".pub-files")).not.toContainText(/\d+\.\d+ KB/);
        const files = dialog.locator(".pub-files");
        const more = dialog.locator(".pub-more");
        await expect(more).toBeVisible();
        await files.evaluate(el => el.scrollTop = el.scrollHeight);
        await expect(more).toBeHidden();
        await files.evaluate(el => el.scrollTop = 0);
        await expect(more).toBeVisible();
        await expect(dialog.getByRole("button", { name: "Sharing details" })).toHaveCount(0);
        await expect(dialog.locator("footer")).not.toContainText("Anyone with the link");
        await page.screenshot({ path: test.info().outputPath("review.png"), animations: "disabled" });
        await expect(table).toContainText("Unchanged");
        const rowColor = await table.evaluate(el => getComputedStyle(el).color);
        await table.hover();
        expect(await dialog.locator(".pub-preview:popover-open").count()).toBe(1);
        await expect(table).toHaveCSS("cursor", "default");
        await expect(table).toHaveCSS("color", rowColor);
        await expect(dialog.getByRole("table", { name: "units results" })).toBeVisible();
        await expect(dialog.locator(".pub-preview:popover-open")).toHaveCSS("animation-name", "none");
        await page.screenshot({ path: test.info().outputPath("hover.png"), animations: "disabled" });
        await page.keyboard.press("Escape");
        await expect(dialog.locator(".pub-preview:popover-open")).toHaveCount(0);
        await expect(dialog).toBeVisible();
      } else {
        await expect(table).toContainText("New");
      }
      if (separate) {
        await page.setViewportSize({ width: 375, height: 680 });
        await table.click();
        await expect(dialog.getByRole("table", { name: "units results" })).toBeVisible();
        await expect(dialog.locator(".pub-preview:popover-open")).toBeInViewport();
        await page.screenshot({ path: test.info().outputPath("mobile.png"), animations: "disabled" });
        await expect(dialog.getByRole("table", { name: "units results" })).toBeVisible();
        expect(await dialog.locator(".modal-body").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await expect(confirm).toBeInViewport();
        await expect(back).toBeInViewport();
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      await dialog.getByRole("button", { name: /swing.tsx/ }).focus();
      await expect(dialog.locator(".pub-preview:popover-open strong")).toHaveText("swing.tsx");
      await expect(dialog.locator(".pub-preview:popover-open pre")).toBeVisible();
      expect(uploads).toEqual([]);
      await confirm.click();
      await expect(dialog.getByText(version === 2 ? "Page updated." : "Your page is live.")).toBeVisible();
      expect(await dialogSize()).toEqual(size);
      if (version === 2) {
        await expect(progress).toHaveAttribute("aria-valuenow", "3");
        await expect(progress).toHaveAttribute("aria-valuetext", "Receipt");
        await expect(back).toHaveCount(0);
      } else await expect(progress).toHaveCount(0);
      const avatar = dialog.locator(".pub-success > .pub-celebrate img");
      await expect(avatar).toHaveCSS("width", "112px");
      await expect.poll(() => avatar.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(dialog.locator(".pub-celebrate")).toHaveAttribute("data-ready", "true");
      await expect(dialog.locator(".pub-seal")).toBeVisible();
      await expect(dialog.locator(".pub-confetti")).toHaveCount(version === 2 ? 0 : 1);
      if (version === 2) await expect(avatar).toHaveAttribute("src", firstAvatar!);
      else if (!separate) {
        firstAvatar = await avatar.getAttribute("src");
        await page.screenshot({ path: test.info().outputPath("created.png"), animations: "disabled" });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(avatar).toHaveCSS("animation-name", "none");
        await expect(dialog.locator(".pub-confetti i").first()).toHaveCSS("animation-name", "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
      const url = (await dialog.getByRole("link", { name: "View page" }).getAttribute("href"))!;
      const card = dialog.locator(".pub-page");
      await expect(card.locator(".pub-badge")).toHaveText(version === 2 ? "Unlisted" : "Private");
      await expect(card.getByRole("button", { name: /Copy page .* link/ })).toBeVisible();
      if (separate) {
        await page.setViewportSize({ width: 375, height: 680 });
        await expect(avatar).toBeInViewport();
        await expect(card.getByRole("button")).toBeInViewport();
        expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.screenshot({ path: test.info().outputPath("mobile-release.png"), animations: "disabled" });
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      const id = url.split("-").at(-1)!;
      expect(readFileSync(join(dir, "models.toml"), "utf8")).toContain(id);
      if (version === 2) await page.screenshot({ path: test.info().outputPath("release.png"), animations: "disabled" });
      await expect(dialog.locator(".pub-success > p")).toHaveCount(0);
      const results = dialog.getByText(/Share individual results/);
      const gap = await results.evaluate(el => el.closest("dialog")!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(32);
      await results.click();
      await expect(dialog.getByRole("link", { name: /View notebook/ })).toHaveCount(0);
      if (version === 2) await page.screenshot({ path: test.info().outputPath("links.png"), animations: "disabled" });
      await expect(dialog.getByRole("link", { name: "View artifact swing" })).toHaveAttribute("href", "/m/swing-" + id);
      await expect(dialog.getByRole("link", { name: "View dataset counties" })).toHaveAttribute("href", "/m/counties-" + id);
      await dialog.getByRole("button", { name: "Close" }).click();
      return url;
    }
    const release = await publish(1);
    // The project alone is enough to find an existing publication in a fresh browser.
    await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("models:publication:")).forEach(k => localStorage.removeItem(k)));
    expect(await publish(2)).toBe(release);
    const separateRelease = await publish(1, true);
    expect(separateRelease).not.toBe(release);
    expect(readFileSync(join(dir, "models.toml"), "utf8").match(/\[\[publications\]\]/g)).toHaveLength(2);
    async function resultPage(kind: "visualization" | "dataset", full: boolean) {
      uploads.length = 0;
      await page.locator(".viewer-bar").getByRole("button", { name: "Publish" }).click();
      const view = kind === "visualization";
      await dialog.getByRole("button", { name: "Create a new page" }).click();
      const label = view ? "Visualization · swing" : "Dataset · counties";
      const opening = dialog.getByRole("combobox", { name: "Show first" });
      await opening.click();
      if (full && view) {
        await opening.press("Escape");
        await expect(dialog.getByRole("listbox")).toBeHidden();
        await opening.click();
      }
      await dialog.getByRole("option", { name: label, exact: true }).click();
      const include = dialog.getByRole("checkbox", { name: /full notebook/ });
      await expect(include).toBeChecked();
      if (!full) await include.uncheck();
      await dialog.getByRole("radio", { name: "Unlisted" }).check();
      if (full && view) await page.screenshot({ path: test.info().outputPath("access.png"), animations: "disabled" });
      await review.click();
      await expect(dialog.getByRole("group", { name: "Page preview" }).getByText(label)).toBeVisible();
      const files = dialog.locator(".pub-files");
      await expect(files).toBeVisible();
      if (full) {
        await expect(dialog.getByText("Full notebook", { exact: true })).toBeVisible();
        await expect(files).toContainText("votes16");
        await expect(files).toContainText("swing.tsx");
      } else {
        await expect(files.getByRole("button", { name: /votes16/ })).toHaveCount(0);
        await expect(files.locator("button")).toHaveCount(view ? 3 : 2);
      }
      await expect(files).toContainText("counties");
      if (view) await page.screenshot({ path: test.info().outputPath(full ? "full-map.png" : "map-only.png"), animations: "disabled" });
      if (!full) {
        await expect(files).toContainText("Excluded");
        await expect(files).toContainText("votes16");
      }
      expect(uploads).toEqual([]);
      await dialog.getByRole("button", { name: "Publish unlisted" }).click();
      const url = await dialog.getByRole("link", { name: "View page" }).getAttribute("href");
      await dialog.getByRole("button", { name: "Close" }).click();
      return url!;
    }
    const map = await resultPage("visualization", true);
    const justMap = await resultPage("visualization", false);
    const data = await resultPage("dataset", true);
    const justData = await resultPage("dataset", false);
    const menu = page.getByRole("navigation", { name: "Pages", exact: true });
    const pages = page.getByRole("button", { name: /other pages/ });
    await pages.click();
    await expect(menu.locator('[aria-current="page"]')).toHaveAccessibleName(title);
    await expect(menu.locator(".page-local svg")).toBeVisible();
    await expect(menu.locator(".page-cover:empty")).toHaveCount(0);
    await expect(menu.locator('a[href="' + justData + '"]')).toBeAttached();
    await page.screenshot({ path: test.info().outputPath("local-pages.png"), animations: "disabled" });
    const paths = await menu.getByRole("link").evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
    expect(paths).toEqual(expect.arrayContaining([link.pathname, release, separateRelease, map, justMap, data, justData]));
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("/m/counties-" + release.split("-").at(-1));
    const count = (paths.length - 1) + " other pages";
    await expect(pages).toHaveText(count);
    await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("models:publication:")).forEach(k => localStorage.removeItem(k)));
    await page.reload();
    await pages.click();
    await menu.locator('a[href="' + release + '"]').click();
    await expect(page).toHaveURL(new URL(release, bare).href);
    await expect(page.getByRole("button", { name: "Remix" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveAttribute("href", link.pathname);
    await expect(pages).toHaveText(count);
    await pages.click();
    expect(await menu.getByRole("link").evaluateAll(nodes => nodes.map(node => node.getAttribute("href")))).toEqual(paths);
    await expect(menu.locator(".page-cover:empty")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("published-pages.png"), animations: "disabled" });
    await menu.getByText("Edit on your computer", { exact: true }).click();
    await expect(page).toHaveURL(bare);
    await expect(page.getByText(/How to edit locally/)).toBeVisible();
    await pages.click();
    await menu.locator('a[href="' + map + '"]').click();
    await expect(pages).toHaveText(count);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(bare);
    await page.close();
    await stop();

    const guest = await browser.newPage();
    try {
      const local: string[] = [];
      guest.on("request", req => { if (new URL(req.url()).port === "47834") local.push(req.url()); });
      for (const url of [map, justMap, data, justData]) {
        await guest.goto(url);
        if (url === map || url === justMap) {
          await expect(guest.frameLocator("iframe").first().getByText("R +3.22 pp")).toBeVisible();
        } else {
          await guest.getByRole("searchbox", { name: "Search rows" }).fill("Harris County");
          await expect(guest.getByRole("cell", { name: "Harris County", exact: true })).toBeVisible();
        }
        const full = url === map || url === data;
        const pages = guest.getByRole("button", { name: full ? "7 other pages" : "1 other page", exact: true });
        await pages.click();
        const menu = guest.getByRole("navigation", { name: "Pages", exact: true });
        await expect(menu.getByRole("link")).toHaveCount(full ? 8 : 2);
        await menu.getByRole("link", { name: full ? "Full Notebook" : "Source", exact: true }).click();
        await expect(guest.locator(".nb-reader")).toBeVisible();
        await expect(guest.getByRole("region", { name: "counties", exact: true })).toHaveCount(full ? 1 : 0);
        await expect(guest.getByRole("button", { name: "Remix" })).toHaveCount(0);
      }
      const id = release.split("-").at(-1);
      await guest.goto("/m/counties-" + id);
      await expect(guest.getByRole("button", { name: "Copy table reference" })).toHaveText(`datasets/${id}@2/counties`);
      await guest.goto(release);
      await guest.getByRole("button", { name: /other pages/ }).click();
      await expect(guest.getByText("Edit on your computer")).toHaveCount(0);
      await guest.keyboard.press("Escape");
      await expect(guest.getByRole("heading", { name: title, exact: true })).toHaveCount(1);
      const frame = guest.frameLocator("iframe").first();
      await expect(frame.getByText("R +3.22 pp")).toBeVisible();
      await guest.getByRole("combobox", { name: "Weight by" }).click();
      await guest.getByRole("option", { name: "2016 votes" }).click();
      await expect(frame.getByText("D +2.86 pp")).toBeVisible();
      await checkReader(guest);
      await expect(frame.getByText("D +2.86 pp")).toBeVisible();
      await expect(frame.getByLabel("Texas county swing")).toBeVisible();
      expect(local).toEqual([]);
    } finally {
      await guest.close();
    }
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("find running previews from recent work only after a click", async ({ page }) => {
  const { url } = await publish(page, await session(page, "find-" + Date.now()), hello);
  await page.goto(url);
  await expect(page.frameLocator("iframe").getByText("Hello from a model")).toBeVisible();

  let requests = 0, running = true;
  await page.route("http://127.0.0.1:47834/projects", route => {
    requests++;
    return running ? route.fulfill({ json: ["/preview/texas-swing-0123456789ab"], headers: { "Access-Control-Allow-Origin": "*" } })
      : route.abort();
  });
  await page.goto("/");
  const strip = page.locator(".recent-strip");
  const find = strip.locator("> *").first();
  await expect(find).toContainText("Find local notebooks");
  await expect(strip.locator("article")).not.toHaveCount(0);
  expect(requests).toBe(0);
  await find.click();
  await expect(strip.getByRole("link", { name: /texas swing/ })).toHaveAttribute("href", "/notebook/local/texas-swing-0123456789ab");
  await page.screenshot({ path: test.info().outputPath("found.png") });
  running = false;
  await find.click();
  await expect(find).toContainText("Run votermodels open");
  await expect(strip.getByRole("link", { name: /texas swing/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("missing.png") });
});
