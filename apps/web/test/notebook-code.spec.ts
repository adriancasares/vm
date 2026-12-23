import { expect, test } from "@playwright/test";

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
const entry = "demo.notebook.md";

for (const colorScheme of ["light", "dark"] as const) {
  test("code uses VS Code colors, shortcuts and suggestions in " + colorScheme + " mode", async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.request.post("/api/dev/sign-in", { data: { userId: "notebook_code_" + colorScheme } });
    const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: {
      [entry]: '# Code\n\n```sql id="close"\nSELECT id, count(*) AS total -- rows\nFROM votes WHERE margin < 0.5 AND state = \'PA\'\n```\n\n' +
        '```tsx id="chart"\n' + tsx + '\n```\n\n```python id="groups" src="./cluster.py"\n```\n',
      "cluster.py": python,
    } } });
    expect(response.ok()).toBeTruthy();
    await page.goto("/notebooks/" + (await response.json()).id);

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
  });
}

test("input blocks import a release, pin or follow updates, upload and declare a domain", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "inputs_" + Date.now() } });
  const response = await page.request.post("/api/v1/notebooks", { data: { entry, files: { [entry]: "\n" } } });
  const { id } = await response.json();
  const dataset = { id: "Abcdef123456", kind: "dataset", title: "County counts", version: 3 };
  await page.route("**/api/v1/publications?q=*", route => route.fulfill({ json: [dataset] }));
  await page.route("**/api/v1/notebooks?input=*", async route => {
    const response = await route.fetch();
    const details = await response.json();
    for (const ref of Object.keys(details.status)) {
      if (ref.startsWith("datasets/" + dataset.id + "@")) {
        details.status[ref] = "datasets/" + dataset.id + "@3";
        details.labels[ref] = dataset.title;
      }
    }
    await route.fulfill({ response, json: details });
  });
  await page.goto("/notebooks/" + id);
  await page.getByRole("textbox", { name: "Notebook content" }).click();
  await page.keyboard.type("/input");
  await page.keyboard.press("Enter");
  await page.getByLabel("Search published datasets").fill(new URL("/p/" + dataset.id, page.url()).href);
  await page.getByRole("option", { name: "County counts" }).click();
  await expect(page.getByRole("combobox", { name: "Version policy" })).toContainText("Pinned · v3");
  await page.getByLabel("Input name").fill("counts");
  const apply = page.getByRole("button", { name: "Apply input" });
  await apply.click();
  const counts = page.getByRole("region", { name: "Input counts" });
  const summary = counts.locator(".nd-input-summary");
  await expect(summary).toHaveText("Published dataset · County counts · Pinned v3");
  const change = counts.getByRole("button", { name: "Change" });
  await change.click();
  await page.getByRole("combobox", { name: "Version policy" }).click();
  await page.getByRole("option", { name: "Follow latest" }).click();
  await expect(summary).toHaveText("Published dataset · County counts · Pinned v3");
  await apply.click();
  await expect(summary).toHaveText("Published dataset · County counts · Follow latest");
  async function insert(type: string) {
    await counts.hover();
    await page.getByRole("button", { name: "Insert after block 1" }).click();
    await page.getByRole("menuitem", { name: "Input", exact: true }).click();
    await page.getByRole("region", { name: /^Input data/ }).getByRole("combobox", { name: "Input type" }).click();
    await page.getByRole("option", { name: type }).click();
  }
  await insert("Private file");
  await page.getByLabel("Input name").fill("mine");
  await page.getByLabel("Upload CSV or JSON to Files").setInputFiles({
    name: "mine.csv", mimeType: "text/csv", buffer: Buffer.from("year,value\n2024,5\n"),
  });
  await expect(page.getByRole("combobox", { name: "Private file" })).toContainText("mine.csv");
  await apply.click();
  await insert("Allowed domain");
  await page.getByLabel("Domain", { exact: true }).fill("api.census.gov");
  await apply.click();
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(summary).toHaveText("Published dataset · County counts · Follow latest");
  await expect(page.locator(".nd-input-summary")).toHaveText([
    "Published dataset · County counts · Follow latest",
    "Allowed domain · api.census.gov · Documentation only",
    "Private file · mine.csv",
  ]);
  await expect(page.locator(".nd-binding").getByRole("combobox")).toHaveCount(0);
  const { files } = await (await page.request.get("/api/v1/notebooks/" + id)).json();
  expect(files[entry]).toContain('ref="datasets/Abcdef123456@latest"');
  expect(files[entry].match(/uid="/g)).toHaveLength(3);
});
