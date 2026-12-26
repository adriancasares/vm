import { expect, test } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

test("a browser grants one private draft to an MCP client and revokes it", async ({ page, baseURL }) => {
  const userId = "agent_" + Date.now();
  await page.request.post("/api/dev/sign-in", { data: { userId } });
  await page.goto("/");
  await page.getByRole("button", { name: userId }).click();
  await page.getByRole("link", { name: "Agent access" }).click();
  const setup = page.getByRole("combobox", { name: "Client" });
  await expect(setup).toHaveValue("ChatGPT");
  await expect(page.getByText("OAuth covers all saved drafts", { exact: false })).toBeVisible();
  await setup.selectOption("Claude");
  await expect(page.locator(".agent-grid pre")).toHaveText(new URL("/mcp", baseURL).href);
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
    expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(["create_model", "read_model", "save_model", "start_edit", "validate_model"]);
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

test("a token for all notebooks explains local Claude setup and works over MCP", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "agent_all_" + Date.now() } });
  await page.goto("/agents");
  // The form is enabled once the page is interactive.
  await page.getByLabel("Token name").fill("Claude desktop");
  await page.getByRole("combobox", { name: "Client" }).selectOption("Claude desktop (local)");
  await expect(page.locator(".agent-grid pre")).toContainText("claude:local");
  await page.getByRole("combobox", { name: "Access" }).selectOption("workspace");
  await expect(page.getByText("run notebook code on your computer")).toBeVisible();
  await page.getByRole("button", { name: "Create token" }).click();
  const token = await page.locator("code.secret").textContent();
  const response = await page.request.post("/mcp", {
    headers: { Authorization: "Bearer " + token, Accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect(await response.text()).toContain("edit_notebook_file");
  await expect(page.getByText("MCP · All model drafts and notebooks")).toBeVisible();
});

test("an open editor keeps unsaved text when an agent advances the draft", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "agent_edit_" + Date.now() } });
  const files = (label: string) => ({ "model.tsx": `export default () => <h1>${label}</h1>` });
  const original = await page.request.post("/api/v1/artifacts", { data: { title: "Shared draft", files: files("Initial") } });
  const { id, draftHash } = await original.json();
  await page.goto("/agents");
  await page.getByLabel("Token name").fill("Draft editor");
  await page.getByRole("combobox", { name: "Access" }).selectOption("edit");
  await page.getByRole("combobox", { name: "Model" }).selectOption(id);
  await expect(page.getByRole("combobox", { name: "Access" })).toHaveValue("edit");
  await page.getByRole("button", { name: "Create token" }).click();
  const headers = { Authorization: "Bearer " + await page.locator("code.secret").textContent() };
  await page.goto("/edit/" + id);
  const editor = page.locator(".cm-content");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(files("Local")["model.tsx"]);
  const saved = await page.request.patch("/api/v1/model", { headers, data: { baseHash: draftHash, files: files("Agent") } });
  expect(saved.status(), await saved.text()).toBe(200);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert")).toContainText("The draft changed");
  await expect(editor).toContainText("Local");
  const remote = await page.request.get("/api/v1/model", { headers });
  expect((await remote.json()).files).toEqual(files("Agent"));
});

test("the standalone reply page can still exchange a code issued through the chat API", async ({ page, browser, baseURL }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "reply_" + Date.now() } });
  const { id: artifactId } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  const source = "export default () => <h1>Start</h1>";
  const response = await page.request.post("/api/v1/chat", { data: { artifactId, source } });
  const { code, id } = await response.json();
  const chat = await browser.newPage();
  try {
    await chat.goto(baseURL + "/reply");
    await chat.getByLabel("Reply code").fill(code);
    await chat.getByRole("button", { name: "Load file" }).click();
    await expect(chat.getByLabel("Proposed file")).toHaveValue(source);
    const suggestion = source.replace("Start", "Forecast");
    await chat.getByLabel("Proposed file").fill(suggestion);
    await chat.getByRole("button", { name: "Send suggestion" }).click();
    await expect(chat.getByText(/Suggestion sent/)).toBeVisible();
    const reply = await page.request.get("/api/v1/chat", { headers: { "X-Reply-Id": id } });
    expect(await reply.json()).toMatchObject({ redeemed: true, source: suggestion });
  } finally { await chat.close(); }
});

test("Add agents updates MCP account status without replacing edits or requiring clipboard access", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.request.post("/api/dev/sign-in", { data: { userId: "providers_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/edit/" + id);
  const ask = page.getByRole("button", { name: "Add agents" });
  const dialog = page.getByRole("dialog", { name: "Add agents" });
  await ask.click();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect(dialog).toContainText("MCP not connected");
  await expect(dialog.getByRole("link", { name: "Set up" })).toHaveAttribute("href", "/agents");
  const prompt = dialog.getByRole("textbox");
  await prompt.fill("Describe this draft");
  await page.keyboard.press("Escape");
  const status = "**/api/v1/keys?view=mcp";
  await page.route(status, route => route.fulfill({ json: ["Claude"] }));
  await ask.click();
  await expect(dialog).toContainText("Claude connected via MCP");
  await expect(dialog.getByRole("link", { name: "Manage" })).toHaveAttribute("href", "/agents");
  await expect(dialog.locator("[data-connected=true]")).toHaveText("Claude connected via MCP");
  await page.unroute(status);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog).toContainText("MCP not connected");
  await expect(dialog.locator("[data-connected=true]")).toHaveCount(0);
  await page.route(status, route => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog).toContainText("MCP status unavailable");
  await dialog.getByRole("button", { name: "Copy prompt" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Copy the selected prompt manually");
  await expect(prompt).toHaveValue("Describe this draft");
  expect(await prompt.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBe("Describe this draft".length);
});

test("all four links prefill the visible prompt without copying or creating a chat request", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.request.post("/api/dev/sign-in", { data: { userId: "tabs_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  // No prompt or credential leaves the test browser.
  for (const host of ["chatgpt.com", "claude.ai"]) {
    await context.route("https://" + host + "/**", route => route.fulfill({ contentType: "text/html", body: "Chat" }));
  }
  let opens = 0;
  page.on("request", r => { if (r.url().endsWith("/api/v1/chat")) opens++; });
  await page.goto("/edit/" + id);
  const ask = page.getByRole("button", { name: "Add agents" });
  const dialog = page.getByRole("dialog", { name: "Add agents" });
  const launchers = dialog.getByRole("group", { name: "Open in" });
  const editor = page.locator(".cm-content");
  await ask.click();
  const prompt = dialog.getByRole("textbox", { name: "Prompt" });
  await expect(dialog.getByRole("textbox")).toHaveCount(1);
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByRole("button")).toHaveCount(1);
  const initial = await prompt.inputValue();
  expect(initial).toContain(baseURL + "/m/" + id);
  expect(initial).toContain("start_edit");
  expect(initial).not.toMatch(/X-Reply|api\/v1\/chat|mdl_agent/);
  await dialog.getByRole("button", { name: "Copy prompt" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(initial);
  await expect(launchers.getByRole("link")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await editor.click();
  const privateText = "export default () => <h1>Private draft</h1>";
  await page.keyboard.insertText(privateText);
  await ask.click();
  await expect(dialog).toContainText("Agents see the saved draft");
  await expect(prompt).toHaveValue(initial);
  await prompt.fill(" ");
  await expect(dialog.getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  await expect(launchers.locator("a[href]")).toHaveCount(0);
  await prompt.fill("X-Reply-Code: private");
  await expect(launchers.locator("a[href]")).toHaveCount(0);
  await expect(dialog.getByRole("alert")).toContainText("Remove credentials");
  const request = "Plot A & B + 10%\nWhat about Δ?";
  await prompt.fill(request);
  expect(opens).toBe(0);
  for (const [name, url] of [
    ["ChatGPT Web", "https://chatgpt.com/?q="], ["Claude Web", "https://claude.ai/new?q="],
    ["ChatGPT Desktop", "codex://threads/new?prompt="], ["Claude Desktop", "claude://claude.ai/new?q="],
  ]) {
    const launch = launchers.getByRole("link", { name: "Open in " + name, exact: true });
    const expected = url + encodeURIComponent(request);
    await expect(launch).toHaveAttribute("href", expected);
    // Verify native links without opening apps on the test machine.
    if (!url.startsWith("https:")) continue;
    const popup = page.waitForEvent("popup");
    await launch.click();
    const other = await popup;
    await other.waitForLoadState();
    expect(other.url()).toBe(expected);
    expect(await other.evaluate(() => !window.opener && !document.referrer)).toBe(true);
    await other.close();
    await page.bringToFront();
  }
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(initial);
  expect(opens).toBe(0);
  await page.keyboard.press("Escape");
  await expect(editor).toContainText("Private draft");
});

test("public pages advertise compact Markdown and link to individual component examples", async ({ request }) => {
  for (const [path, alternate] of [
    ["/?page=2", "/.md?page=2"],
    ["/datasets", "/datasets.md"],
    ["/docs/agents?model=abc", "/docs/agents.md?model=abc"],
    ["/docs/component-gallery?component=Slider", "/docs/component-gallery.md?component=Slider"],
  ]) {
    const html = await request.get(path);
    expect(await html.text()).toContain('rel="alternate" type="text/markdown" href="' + alternate + '"');
    const response = await request.get(alternate);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/markdown");
    expect(await response.text()).not.toMatch(/<html|<script|<iframe|<svg/);
  }
  const gallery = await (await request.get("/docs/component-gallery.md")).text();
  expect(gallery).toContain("[Slider](/docs/component-gallery.md?component=Slider)");
  expect(gallery).not.toContain("export default");
  const slider = await (await request.get("/docs/component-gallery.md?component=Slider")).text();
  expect(slider).toContain("```tsx");
  expect(slider).toContain("export default function Model()");
  expect((await request.get("/docs/component-gallery.md?component=unknown")).status()).toBe(404);
  expect((await request.get("/agents.md")).status()).toBe(404);
});

test("a public fetch points to a working MCP server and supplies the start_edit arguments", async ({ page, request, baseURL }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "mcp_discovery_" + Date.now() } });
  const files = { "model.tsx": "export default () => <p>Example</p>" };
  const created = await page.request.post("/api/v1/artifacts", { data: { title: "MCP example", files } });
  const { id, draftHash } = await created.json();
  const publish = "/api/v1/artifacts/" + id + "/publish";
  const grant = await page.request.post("/api/v1/keys", { data: { scope: "edit", artifactId: id } });
  expect(grant.status()).toBe(201);
  const token = await grant.json();
  const client = new Client({ name: "discovery-test", version: "1" });
  try {
    await page.request.post(publish, { data: { visibility: "public" } });
    const pageUrl = "/m/" + id;
    const html = await request.get(pageUrl);
    const server = html.headers().link.match(/<([^>]+)>; rel="related"/)?.[1];
    expect(server).toBe(new URL("/mcp", baseURL).href);
    expect(html.headers().link).toContain("/docs/agents?model=" + id);
    expect((await request.head(pageUrl)).headers().link).toBe(html.headers().link);
    const summary = await request.get(pageUrl + ".md");
    expect(summary.headers().link).toBe(html.headers().link);
    const text = await summary.text();
    expect(text).toContain(server);
    expect(text.indexOf(server!)).toBeLessThan(text.indexOf("POST "));
    const args = text.match(/`start_edit` with `(\{[^`]+\})`/)?.[1];
    expect(args).toBe(JSON.stringify({ modelId: id }));
    expect((await request.get(server!)).status()).toBe(401);
    await client.connect(new StreamableHTTPClientTransport(new URL(server!), {
      requestInit: { headers: { Authorization: "Bearer " + token.key } },
    }));
    const result = await client.callTool({ name: "start_edit", arguments: JSON.parse(args!) });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse((result.content as { text: string }[])[0].text)).toMatchObject({ mode: "direct", modelId: id });
  } finally {
    await client.close();
    await page.request.delete("/api/v1/keys", { data: { id: token.id } });
    await page.request.post(publish, { data: { visibility: "private", hash: draftHash } });
  }
});

test("a public link gives an agent a temporary live preview, a reader a copy and the owner a draft", async ({ page, browser, request }) => {
  const files = (label: string) => ({ "model.tsx": `export default () => <h1>${label}</h1>` });
  const stamp = Date.now();
  await page.request.post("/api/dev/sign-in", { data: { userId: "fork_owner_" + stamp } });
  const response = await page.request.post("/api/v1/artifacts", { data: { title: "Water use", files: files("Published") } });
  const { id, draftHash } = await response.json();
  const denied = await page.request.get("/m/" + id + ".md", { maxRedirects: 0 });
  expect(denied.status()).toBe(404);
  expect(denied.headers().location).toBeUndefined();
  expect(denied.headers().link).toBeUndefined();
  const index = await (await page.request.get("/.md?mine=1&starred=1")).text();
  expect(index).toContain("# Public models");
  expect(index).not.toContain(id);
  expect(index).toBe(await (await request.get("/index.md")).text());
  const publish = await page.request.post("/api/v1/artifacts/" + id + "/publish", { data: { visibility: "public" } });
  expect(publish.status(), await publish.text()).toBe(200);
  const path = "/m/water-use-" + id;
  expect(await (await request.get("/.md")).text()).toContain("[Water use](" + path + ".md)");
  const summary = await request.get("/m/" + id, { headers: { accept: "text/markdown" } });
  expect(summary.headers()["content-type"]).toContain("text/markdown");
  expect(summary.headers().vary).toContain("Accept");
  const text = await summary.text();
  expect(text).toContain("# Water use");
  expect(text).not.toMatch(/iframe|<script|<svg|Published|mdl_edit_/);
  expect(await (await request.get(path + "?format=markdown")).text()).toBe(text);
  const suffix = await request.get("/m/old-" + id + ".md?lite", { headers: { accept: "text/html" } });
  expect(suffix.url()).toBe(summary.url() + ".md?lite");
  expect(suffix.headers()["content-type"]).toContain("text/markdown");
  expect(await suffix.text()).toBe(text);
  expect((await request.head(path + ".md")).headers()["content-type"]).toContain("text/markdown");
  const guide = new URL("/docs/agents.md?model=" + id, summary.url()).href;
  expect(text).toContain(guide);
  const instructions = await request.get(guide);
  expect(instructions.headers()["content-type"]).toContain("text/markdown");
  const mcp = new URL("/mcp", summary.url()).href;
  expect(await instructions.text()).toContain(mcp);
  expect(await instructions.text()).toContain("POST /api/v1/models/" + id + "/edit");
  const endpoint = text.match(/POST (https?:[^\s`]+)/)?.[1];
  expect(endpoint).toBe(new URL("/api/v1/models/" + id + "/edit", summary.url()).href);
  const html = await request.get(path);
  expect(html.headers()["content-type"]).toContain("text/html");
  expect(html.headers().vary).toContain("Accept");
  const document = await html.text();
  expect(document).not.toContain("Published");
  expect(document).toContain("/api/v1/artifacts/" + id + "/preview/" + draftHash);
  const body = document.split("<body>")[1].split("<iframe")[0];
  expect(body).toContain(mcp);
  expect(body.indexOf(mcp)).toBeLessThan(body.indexOf("POST " + endpoint));
  expect(document).toContain("POST " + endpoint);
  expect(document.indexOf("POST " + endpoint)).toBeLessThan(document.indexOf("<iframe"));
  expect(document).toContain('rel="alternate" type="text/markdown" href="' + summary.url() + '.md"');
  const start = await request.post(endpoint!);
  expect(start.status(), await start.text()).toBe(201);
  const { previewUrl, editToken, mode } = await start.json();
  expect(mode).toBe("fork");
  const headers = { authorization: "Bearer " + editToken };
  const change = { baseHash: draftHash, files: files("Edited estimate") };
  const reader = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await reader.goto(previewUrl);
    await expect(reader.getByText(/Expires in/)).toBeVisible();
    await expect(reader.frameLocator("iframe").getByText("Published")).toBeVisible();
    const saved = await request.patch("/api/v1/model", { headers, data: change });
    expect(saved.status(), await saved.text()).toBe(200);
    await expect(reader.frameLocator("iframe").getByText("Edited estimate")).toBeVisible();
    await reader.getByLabel("Local user ID").fill("fork_reader_" + stamp);
    await reader.getByRole("button", { name: "Sign in to save" }).click();
    await expect(reader.getByRole("button", { name: "Apply changes" })).toHaveCount(0);
    await reader.getByRole("button", { name: "Save to my account" }).click();
    await expect(reader).toHaveURL(/\/notebook\/\w+\?focus=\w+$/);
    const notebook = new URL(reader.url());
    const [binding] = await (await reader.request.get("/api/v1/publications?notebook=" + notebook.pathname.split("/").pop())).json();
    expect(binding.uid).toBe(notebook.searchParams.get("focus"));
    const copy = await reader.request.get("/api/v1/artifacts/" + binding.id);
    expect((await copy.json()).artifact).toMatchObject({ visibility: "private", forkedFrom: id, publishedHash: null });
    await expect(reader.locator(".cm-content")).toContainText("Edited estimate");
    await page.goto(previewUrl);
    await expect(page.getByRole("link", { name: /Connect via MCP/ })).toBeVisible();
    await page.getByRole("button", { name: "View source" }).click();
    await expect(page.locator("pre")).toContainText("Edited estimate");
    await page.getByRole("button", { name: "Apply changes" }).click();
    const original = await (await page.request.get("/api/v1/artifacts/" + id)).json();
    await expect(page).toHaveURL(url => url.pathname === "/notebook/" + original.release.notebookId && url.searchParams.has("focus"));
    await expect(page.locator(".cm-content")).toContainText("Edited estimate");
    expect((await request.get("/api/v1/model", { headers })).status()).toBe(401);
    let loads = 0;
    reader.on("request", req => {
      if (new URL(req.url()).pathname === "/api/v1/artifacts/" + id + "/preview/" + draftHash) loads++;
    });
    await reader.goto("/m/" + id);
    await expect(reader.frameLocator("iframe").getByText("Published")).toBeVisible();
    expect(loads).toBe(1);
    const bar = reader.locator(".viewer-bar");
    await expect(bar.getByRole("link", { name: "Models", exact: true }).locator("img")).toBeVisible();
    await expect(bar).not.toHaveCSS("box-shadow", "none");
    await reader.getByRole("button", { name: "More", exact: true }).click();
    await reader.getByRole("link", { name: "Edit with an agent" }).click();
    await expect(reader.getByText(mcp, { exact: true })).toBeVisible();
    await expect(reader.getByText("POST /api/v1/models/" + id + "/edit")).toBeVisible();
    await expect(reader.getByText("start_edit", { exact: true })).toBeVisible();
  } finally {
    await reader.close();
    await page.request.post("/api/v1/artifacts/" + id + "/publish", { data: { visibility: "private", hash: draftHash } });
  }
});

test("a direct editing token updates an idle owner's editor and preserves local changes", async ({ page, request }) => {
  const files = (label: string) => ({ "model.tsx": `export default () => <h1>${label}</h1>` });
  await page.request.post("/api/dev/sign-in", { data: { userId: "follow_" + Date.now() } });
  const created = await page.request.post("/api/v1/artifacts", { data: { files: files("Start") } });
  const { id, draftHash } = await created.json();
  const session = await page.request.post("/api/v1/models/" + id + "/edit");
  const { previewUrl, editToken, mode } = await session.json();
  expect(mode).toBe("direct");
  expect((await request.get("/edit/" + id + "/draft")).status()).toBe(404);
  const headers = { authorization: "Bearer " + editToken };
  const save = (baseHash: string, label: string) => request.patch("/api/v1/model", { headers, data: { baseHash, files: files(label) } });
  await page.goto(previewUrl);
  const editor = page.locator(".cm-content");
  await expect(editor).toContainText("Start");
  const saved = await save(draftHash, "Agent version");
  expect(saved.status()).toBe(200);
  await expect(editor).toContainText("Agent version");
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(files("Unsaved")["model.tsx"]);
  expect((await save((await saved.json()).draftHash, "Newer")).status()).toBe(200);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert")).toContainText("The draft changed");
  await expect(editor).toContainText("Unsaved");
});
