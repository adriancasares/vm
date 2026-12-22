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
