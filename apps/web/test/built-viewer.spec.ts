import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The production build transforms light-dark() values in custom properties.
// The dev server leaves them native, so test the emitted stylesheets here.
test("the local bar stays dark while its menu and published views follow the system", async ({ page }) => {
  const assets = new URL("../build/client/assets/", import.meta.url);
  const styles = readdirSync(assets).filter(file => /^(root|preview|publication)-.*\.css$/.test(file));
  await page.setContent(`
    <main class="local-reader">
      <header class="chrome viewer-bar">Local dev<div class="viewer-popover">More</div></header>
    </main>
    <header class="chrome viewer-bar">Published</header>
  `);
  for (const file of styles) await page.addStyleTag({ content: readFileSync(new URL(file, assets), "utf8") });

  const local = page.locator(".local-reader .viewer-bar");
  const dark = "rgb(32, 35, 38)";
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(local).toHaveCSS("background-color", dark);
    await expect(local).toHaveCSS("color", "rgb(241, 242, 243)");
    const surface = colorScheme === "light" ? "rgb(255, 255, 255)" : dark;
    await expect(page.locator(".viewer-popover")).toHaveCSS("background-color", surface);
    await expect(page.locator("body > .viewer-bar")).toHaveCSS("background-color", surface);
  }
});
