import { readFileSync } from "node:fs";
import type { CliReceipt, Visibility } from "@models/protocol";
import { expect, type Page } from "@playwright/test";

export const example = (name: string) => readFileSync(new URL(`../../../examples/${name}/model.tsx`, import.meta.url), "utf8");
export const hello = `export default function Model() { return <h1>Hello from a model</h1>; }`;

/** Start a local session without the sign-in form. Returns the account ID. */
export async function session(page: Page, userId: string) {
  const response = await page.request.post("/api/dev/sign-in", { data: { userId } });
  expect(response.ok()).toBe(true);
  return (await response.json()).user.id as string;
}

/** Publish one visualization through the endpoints that `votermodels publish` uses. */
export async function publish(page: Page, account: string, source: string,
                              { title = "Browser test", visibility = "private" as Visibility } = {}, base?: CliReceipt) {
  const review = {
    kind: "artifact", mode: "presentation", target: "model", title, visibility, tables: [],
    source: { entry: "model.notebook.md", files: {
      "model.notebook.md": '```tsx id="model" src="./model.tsx"\n```', "model.tsx": source,
    } },
  };
  const post = async (operation: string, data: object) => {
    const response = await page.request.post("/api/v1/cli/" + operation, { data });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const { plan } = await post("plan", { account, review, base });
  return await post("finalize", { plan }) as CliReceipt;
}
