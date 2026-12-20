import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function signIn(page: Page, userId: string) {
  await page.goto("/");
  await page.getByLabel("Local user ID").fill(userId);
  await page.getByRole("button", { name: "Sign in locally" }).click();
  await expect(page.getByText(userId.toLowerCase(), { exact: true })).toBeVisible();
}

async function create(page: Page, source?: string) {
  await page.getByLabel("Title").fill("Browser test");
  if (source) await page.locator('textarea[name="source"]').fill(source);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL("**/m/*");
  return page.url();
}

test("local IDs reopen private previews and keep them out of other accounts", async ({ page }) => {
  await signIn(page, "Preview_owner");
  const url = await create(page);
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

test("the saved swingometer loads synthetic data and responds to host controls", async ({ page }) => {
  await signIn(page, "preview_map");
  await create(page, await readFile(new URL("../../../examples/swingometer/model.tsx", import.meta.url), "utf8"));
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("canvas")).toBeVisible();
  await expect(frame.getByText("23 Democratic")).toBeVisible();
  await page.getByRole("slider").press("End");
  await expect(frame.getByText("23 Democratic")).toHaveCount(0);
});

test("unlisted viewers see only the published revision", async ({ page, browser }) => {
  await signIn(page, "preview_publisher");
  await page.getByLabel("Visibility").selectOption("unlisted");
  const url = await create(page);
  const api = "/api/v1/artifacts/" + url.split("/").pop();
  const reader = await browser.newPage();
  try {
    const response = await reader.goto(url);
    await expect(reader.getByText("Not published yet")).toBeVisible();
    expect(await response?.text()).not.toContain("Hello from a model");
    expect((await page.request.post(api + "/publish", { data: {} })).ok()).toBe(true);
    const files = { "model.tsx": "export default () => <h1>New draft</h1>" };
    expect((await page.request.put(api + "/files", { data: { files } })).ok()).toBe(true);
    const published = await reader.reload();
    await expect(reader.frameLocator("iframe").getByRole("heading")).toHaveText("Hello from a model");
    expect(await published?.text()).not.toContain("New draft");
  } finally {
    await reader.close();
  }
});

test("a broken saved model shows its compile diagnostic", async ({ page }) => {
  await signIn(page, "preview_error");
  await create(page, "const broken = ;");
  await expect(page.getByRole("alert")).toContainText("model.tsx");
  await expect(page.locator("iframe")).toHaveCount(0);
});
