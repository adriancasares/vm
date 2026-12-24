import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const binary = fileURLToPath(new URL("../../../packages/cli/models", import.meta.url));
const example = new URL("../../../examples/notebooks/texas-swing/", import.meta.url);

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
  await viewer.getByRole("button", { name: "Data", exact: true }).click();
  await expect(viewer.getByRole("table", { name: "counties results" })).toBeVisible();
  await viewer.getByRole("button", { name: "Results", exact: true }).click();
  await page.getByRole("button", { name: "Execution graph" }).click();
  await expect(viewer.locator(".nd-graph")).toBeVisible();
  await viewer.getByRole("button", { name: "Back to results" }).click();
  await page.getByRole("button", { name: "Notebook files" }).click();
  await page.locator(".nb-files button").filter({ hasText: "swing.tsx" }).click();
  await expect(viewer.locator(".cm-content")).toHaveAttribute("aria-readonly", "true");
  await viewer.getByRole("button", { name: "Back to results" }).click();
  await expect(viewer.locator("iframe")).toBeVisible();
}

test("verify a local notebook, sign in, publish twice and read it without the CLI", async ({ page, browser, baseURL }) => {
  test.skip(!existsSync(binary), "Build the Bun CLI with pnpm --filter @models/cli compile first");
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const dir = mkdtempSync(join(tmpdir(), "models-preview-"));
  for (const file of ["weights.notebook.md", "swing.tsx"]) copyFileSync(new URL(file, example), join(dir, file));
  const cli = spawn(binary, ["dev", dir, "--allow-run", "--allow-publish"], {
    env: { ...process.env, MODELS_ORIGIN: baseURL }, stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(cli, "exit");
  const stop = async () => {
    if (!cli.killed) cli.kill();
    await exited;
  };
  try {
    const lines = createInterface({ input: cli.stdout });
    let preview = "";
    for await (const line of lines) {
      if (line.trim().startsWith(baseURL + "/preview/")) {
        preview = line.trim();
        break;
      }
    }
    expect(preview).toBeTruthy();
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
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByText("The verification run matched the original results.")).toBeVisible({ timeout: 60000 });
    await expect(page.frameLocator("iframe").first().getByText("R +3.22 pp")).toBeVisible();

    await checkReader(page);
    // Hold the full table until the user has searched the initial five rows.
    const search = page.locator(".nb-preview").getByRole("searchbox", { name: "Search rows" });
    let releaseRows!: () => void;
    const waiting = new Promise<void>(resolve => { releaseRows = resolve; });
    await page.route(url => url.pathname === "/artifact" && url.searchParams.get("path") === link.pathname + "/counties",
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
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByLabel("Local user ID").fill(user);
    await page.getByRole("button", { name: "Sign in locally" }).click();
    await expect(page.getByText(user, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(bare);

    const dialog = page.getByRole("dialog");
    async function publish(version: number, separate = false) {
      await page.locator(".local-toolbar").getByRole("button", { name: "Publish" }).click();
      if (version === 1 && !separate) {
        const target = dialog.getByRole("combobox", { name: "Publish as" });
        await target.selectOption({ label: "Artifact · swing" });
        await expect(dialog.getByText("New artifact release")).toBeVisible();
        await expect(dialog.getByLabel("Include", { exact: true })).toHaveCount(0);
        await target.selectOption({ label: "Dataset · counties" });
        await expect(dialog.getByText("New dataset release")).toBeVisible();
        await target.selectOption({ index: 0 });
      }
      await dialog.getByRole("combobox", { name: "Include" }).selectOption("reproducible");
      await dialog.getByRole("combobox", { name: "Visibility" }).selectOption("unlisted");
      await expect(dialog.getByText("units · Arrow", { exact: true })).toBeVisible();
      if (version > 1) await expect(dialog.getByText("Updates version 1")).toBeVisible();
      if (separate) {
        await dialog.getByRole("checkbox", { name: /Create a separate/ }).check();
        await expect(dialog.getByText("New notebook release")).toBeVisible();
      }
      await dialog.getByRole("checkbox", { name: /I reviewed/ }).check();
      await dialog.getByRole("button", { name: "Confirm publish" }).click();
      await expect(dialog.getByText("Version " + version + " is ready.")).toBeVisible();
      const url = (await dialog.getByRole("link", { name: "View notebook " + title }).getAttribute("href"))!;
      const id = url.split("-").at(-1);
      await expect(dialog.getByRole("link", { name: "View artifact swing" })).toHaveAttribute("href", "/m/swing-" + id);
      await expect(dialog.getByRole("link", { name: "View dataset counties" })).toHaveAttribute("href", "/m/counties-" + id);
      await expect(dialog.getByRole("link", { name: "Edit private notebook" })).toHaveAttribute("href", /^\/notebooks\//);
      await dialog.getByRole("button", { name: "Done" }).click();
      return url;
    }
    const release = await publish(1);
    expect(await publish(2)).toBe(release);
    expect(await publish(1, true)).not.toBe(release);
    await page.close();
    await stop();

    const guest = await browser.newPage();
    try {
      const local: string[] = [];
      guest.on("request", req => { if (new URL(req.url()).port === "47834") local.push(req.url()); });
      await guest.goto(release);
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
  await page.request.post("/api/dev/sign-in", { data: { userId: "find-" + Date.now() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "Artifact", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create" });
  await dialog.getByLabel("Title").fill("Example chart");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/notebooks\//);

  let requests = 0, running = true;
  await page.route("http://127.0.0.1:47834/projects", route => {
    requests++;
    return running ? route.fulfill({ json: ["/preview/texas-swing-0123456789ab"], headers: { "Access-Control-Allow-Origin": "*" } })
      : route.abort();
  });
  await page.goto("/");
  const strip = page.locator(".recent-strip");
  const find = strip.locator("> *").first();
  await expect(find).toContainText("Find preview environments");
  await expect(strip.locator("article")).not.toHaveCount(0);
  expect(requests).toBe(0);
  await find.click();
  await expect(strip.getByRole("link", { name: /texas swing/ })).toHaveAttribute("href", "/preview/texas-swing-0123456789ab");
  await page.screenshot({ path: test.info().outputPath("found.png") });
  running = false;
  await find.click();
  await expect(find).toContainText("Start or restart models dev");
  await expect(strip.getByRole("link", { name: /texas swing/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("missing.png") });
});
