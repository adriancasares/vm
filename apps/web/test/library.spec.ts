import { expect, test } from "@playwright/test";

// Run against the separate prototype worktree. Only write private test data.
test.use({ baseURL: "http://localhost:2730" });

test("public links, saved datasets and notebook authorship", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Explore", "My Library", "Docs"]);
  await expect(page.getByText("Your recent work")).toHaveCount(0);
  await page.goto("/p/USStates2024");
  await expect(page).toHaveURL(/\/m\/us-states-and-electoral-votes-USStates2024$/);
  await page.getByLabel("Search rows").fill("Michigan");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByText("View notebook", { exact: true }).click();
  await expect(page.getByText("Notebook source", { exact: true })).toBeVisible();
  await page.request.post("/api/dev/sign-in", { data: { userId: "library_" + Date.now() } });
  await page.goto("/?type=dataset");
  const star = page.getByRole("button", { name: "Star US states and electoral votes" });
  await star.click();
  await expect(star).toBeEnabled();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "My Library" }).click();
  await page.getByRole("link", { name: "Starred" }).click();
  await expect(page.locator(".content-grid h3")).toHaveText(["US states and electoral votes"]);
  await page.getByRole("link", { name: "Explore" }).click();
  await expect(page.getByText("Your recent work")).toHaveCount(0);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Artifact", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create" });
  await dialog.getByLabel("Title").fill("Example chart");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/notebooks\/\w+\?focus=/);
  await expect(page.frameLocator("iframe").first().getByText("Hello from a model")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "My Library" }).click();
  await expect(page.locator(".book-title")).toContainText("Example chart");
  await page.getByLabel("Publication status").selectOption("published");
  await expect(page.locator(".book-title")).toHaveCount(0);
  await page.getByRole("link", { name: "Explore" }).click();
  await expect(page.locator(".recent-strip h3")).toHaveText(["Example chart"]);
});

test("Create stays visible on a phone and uploads open as private notebooks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post("/api/dev/sign-in", { data: { userId: "mobile_" + Date.now() } });
  await page.goto("/");
  await page.getByRole("link", { name: "Notebooks", exact: true }).click();
  const create = page.getByRole("button", { name: "Create", exact: true });
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.click();
  await page.getByRole("button", { name: "Dataset from file" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "example.csv", mimeType: "text/csv", buffer: Buffer.from("state,count\nNY,8\n"),
  });
  await page.getByRole("button", { name: "Create notebook" }).click();
  await expect(page).toHaveURL(/\/notebooks\/\w+$/);
  await page.goto("/library/files");
  await page.getByRole("button", { name: "Star example.csv" }).click();
  await expect(page.getByRole("button", { name: "Star example.csv" })).toBeEnabled();
  await page.getByRole("link", { name: "Starred" }).click();
  await expect(page.locator(".content-grid h3")).toHaveText(["example.csv"]);
});
