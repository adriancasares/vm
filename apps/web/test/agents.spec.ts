import { expect, test } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

test("a browser grants one private draft to an MCP client and revokes it", async ({ page, baseURL }) => {
  const userId = "agent_" + Date.now();
  await page.request.post("/api/dev/sign-in", { data: { userId } });
  await page.goto("/");
  await page.getByRole("button", { name: userId }).click();
  await page.getByRole("link", { name: "Agent access" }).click();
  await page.getByLabel("Token name").fill("Test client");
  await page.getByRole("combobox", { name: "Access" }).selectOption("create");
  await page.getByRole("button", { name: "Create token" }).click();
  const secret = page.locator("code.secret");
  await expect(secret).toBeVisible();
  const headers = { Authorization: "Bearer " + await secret.textContent() };
  await page.getByRole("button", { name: "Done" }).click();
  await expect(secret).toHaveCount(0);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", baseURL), { requestInit: { headers } }));
  try {
    expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(["create_model", "read_model", "save_model"]);
    const files = { "model.tsx": "export default function Model() { return <p>Hello</p> }" };
    const created = await client.callTool({ name: "create_model", arguments: { title: "From MCP", files } });
    expect(created.isError).toBeFalsy();
    const read = await page.request.get("/api/v1/model", { headers });
    const { draftHash } = await read.json();
    expect(draftHash).toBeTruthy();
    const save = await client.callTool({ name: "save_model", arguments: {
      baseHash: draftHash, files: { "model.tsx": files["model.tsx"].replace("Hello", "Edited") },
    } });
    expect(save.isError).toBeFalsy();
    await page.reload();
    await expect(page.getByText(/From MCP/, { exact: false }).last()).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByText("No connections yet.")).toBeVisible();
    expect((await page.request.get("/api/v1/model", { headers })).status()).toBe(401);
  } finally {
    await client.close();
  }
});
