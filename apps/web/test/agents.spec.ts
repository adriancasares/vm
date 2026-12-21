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

test("copied instructions let a signed-out chat load one snapshot and propose an edit", async ({ page, browser, baseURL }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.request.post("/api/dev/sign-in", { data: { userId: "prompt_" + Date.now() } });
  const initial = "export default () => <h1>Start</h1>";
  const created = await page.request.post("/api/v1/artifacts", { data: { files: { "model.tsx": initial } } });
  const { id, draftHash } = await created.json();
  await page.goto("/edit/" + id);
  const editor = page.locator(".cm-content");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(initial.replace("Start", "Unsaved"));
  await page.getByRole("button", { name: "Add agents" }).click();
  const panel = page.getByRole("dialog", { name: "Add agents" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("textbox")).toHaveCount(1);
  await expect(page.getByLabel("Available for")).toHaveValue("15");
  await page.getByLabel("Available for").selectOption("30");
  const opening = page.waitForRequest(r => r.url().endsWith("/api/v1/chat") && r.method() === "POST");
  await page.getByRole("button", { name: "Copy prompt" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect((await opening).postDataJSON().minutes).toBe(30);
  expect(prompt).toContain("what we've discussed");
  expect(prompt).toContain("instructions and tools");
  expect(prompt).not.toContain("X-Reply-Token");
  await expect(panel.getByText("Available tools")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  expect(prompt).not.toContain("Unsaved");
  expect(prompt).not.toContain(id);
  expect(prompt).not.toContain("mdl_agent_");
  const code = prompt.match(/X-Reply-Code: (\w{24})/)![1];
  const suggestion = initial.replace("Start", "Forecast");
  const chat = await browser.newPage();
  try {
    await chat.goto(baseURL + "/reply");
    await chat.getByLabel("Reply code").fill(code);
    await chat.getByRole("button", { name: "Load file" }).click();
    await expect(chat.getByLabel("Proposed file")).toHaveValue(initial.replace("Start", "Unsaved"));
    await expect(chat.getByLabel("Reply code")).toHaveCount(0);
    const replay = await chat.request.post(baseURL + "/api/v1/chat", { headers: { "X-Reply-Code": code } });
    expect(replay.status()).toBe(404);
    await page.bringToFront();
    await page.getByRole("button", { name: "Connected" }).click();
    await expect(panel.getByText("File loaded")).toBeVisible();
    await expect(panel.getByText("Available tools")).toBeVisible();
    await expect(panel.getByText("Suggest an edit")).toBeVisible();
    await expect(panel.getByRole("button", { name: /Copy prompt|Copied/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await chat.bringToFront();
    await chat.getByLabel("Proposed file").fill(suggestion);
    await chat.getByRole("button", { name: "Send suggestion" }).click();
    await expect(chat.getByText(/Suggestion sent/)).toBeVisible();
  } finally { await chat.close(); }
  await page.bringToFront();
  await page.getByRole("button", { name: "Review edit" }).click();
  await expect(page.getByLabel("Proposed file")).toHaveValue(suggestion);
  await expect(editor).toContainText("Unsaved");
  await page.getByRole("button", { name: "Apply to editor" }).click();
  await expect(editor).toContainText("Forecast");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  expect((await (await page.request.get("/api/v1/artifacts/" + id)).json()).artifact.draftHash).toBe(draftHash);
  await editor.press("ControlOrMeta+z");
  await expect(editor).toContainText("Unsaved");
});

test("blank files can start from a text-only chat without a connection", async ({ page }) => {
  await page.request.post("/api/dev/sign-in", { data: { userId: "offline_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.route("**/api/v1/chat", route => route.abort());
  await page.goto("/edit/" + id);
  await page.getByRole("button", { name: "Add agents" }).click();
  await page.getByRole("button", { name: "Copy prompt" }).click();
  await expect(page.getByText(/Direct replies unavailable/)).toBeVisible();
  await expect(page.getByText(/Copy the selected prompt/)).toBeVisible();
  const prompt = await page.getByRole("textbox", { name: "Prompt" }).inputValue();
  expect(prompt).toContain("Create my Models file");
  expect(prompt).not.toContain("X-Reply-Code");
  const source = "export default () => <h1>New forecast</h1>";
  await page.getByLabel("Paste the chat’s code").fill("```tsx\n" + source + "\n```");
  await page.getByRole("button", { name: "Apply to editor" }).click();
  await expect(page.locator(".cm-content")).toHaveText(source);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.reload();
  await expect(page.locator(".cm-content")).toHaveText(source);
});

test("the popover waits for Copy prompt and End access revokes an unused code", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.request.post("/api/dev/sign-in", { data: { userId: "cancel_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  const path = "/api/v1/chat";
  let opens = 0;
  page.on("request", request => {
    if (request.url().endsWith(path) && request.method() === "POST") opens++;
  });
  await page.goto("/edit/" + id);
  await page.getByRole("button", { name: "Add agents" }).click();
  await page.getByLabel("Available for").selectOption("5");
  expect(opens).toBe(0);
  await page.getByRole("button", { name: "Copy prompt" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(opens).toBe(1);
  const code = prompt.match(/X-Reply-Code: (\w{24})/)![1];
  const closed = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "End access" }).click();
  expect((await closed).status()).toBe(204);
  const replay = await page.request.post(path, { headers: { "X-Reply-Code": code } });
  expect(replay.status()).toBe(404);
});

test("a background reply cannot replace a newer edit", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.request.post("/api/dev/sign-in", { data: { userId: "newer_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  await page.goto("/edit/" + id);
  await page.getByRole("button", { name: "Add agents" }).click();
  await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Copy prompt" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  const code = prompt.match(/X-Reply-Code: (\w{24})/)![1];
  const editor = page.locator(".cm-content");
  await editor.click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.insertText("export default () => <h1>Newer edit</h1>");
  const exchange = await page.request.post("/api/v1/chat", { headers: { "X-Reply-Code": code } });
  const { tools, replyToken } = await exchange.json();
  const [tool] = tools;
  expect(tool.name).toBe("submit_suggestion");
  expect(tool.path).toBe("/api/v1/chat");
  const proposed = await page.request.fetch(tool.path, {
    method: tool.method, headers: { [tool.tokenHeader]: replyToken, "Content-Type": tool.contentType },
    data: "export default () => <h1>Suggestion</h1>",
  });
  expect(proposed.ok()).toBeTruthy();
  await page.getByRole("button", { name: "Review edit" }).click();
  await expect(page.getByRole("alert")).toContainText("editor changed");
  await expect(page.getByRole("button", { name: "Apply to editor" })).toBeDisabled();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(editor).toContainText("Newer edit");
});

test("all four launchers copy the same prompt and share one private review session", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.request.post("/api/dev/sign-in", { data: { userId: "tabs_" + Date.now() } });
  const { id } = await (await page.request.post("/api/v1/artifacts", { data: {} })).json();
  // No prompt or credential leaves the test browser.
  for (const host of ["chatgpt.com", "claude.ai"]) {
    await context.route("https://" + host + "/**", route => route.fulfill({ contentType: "text/html", body: "Chat" }));
  }
  // Capture desktop launches without handing off to an installed app.
  await page.addInitScript(() => {
    const open = window.open;
    window.open = (url, target, features) => {
      if (String(url).startsWith("https:")) return open(url, target, features);
      document.body.dataset.launch = String(url);
      return null;
    };
  });
  let opens = 0;
  page.on("request", r => { if (r.url().endsWith("/api/v1/chat") && r.method() === "POST") opens++; });
  await page.goto("/edit/" + id);
  const ask = page.getByRole("button", { name: "Add agents" });
  const dialog = page.getByRole("dialog", { name: "Add agents" });
  const launchers = dialog.getByRole("group", { name: "Open in" });
  const editor = page.locator(".cm-content");
  await ask.click();
  const prompt = dialog.getByRole("textbox", { name: "Prompt" });
  await expect(prompt).toHaveValue(/Create my Models file/);
  await expect(launchers.getByRole("button")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await editor.click();
  const privateText = "export default () => <h1>Private draft</h1>";
  await page.keyboard.insertText(privateText);
  await ask.click();
  await expect(prompt).toHaveValue(/Update my Models file/);
  await prompt.fill(" ");
  await expect(dialog.getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  await expect(launchers.getByRole("button", { disabled: true })).toHaveCount(4);
  const request = "Plot A & B + 10%\nWhat about Δ?";
  await prompt.fill(request);
  expect(opens).toBe(0);
  let instructions = "";
  for (const [name, url] of [
    ["ChatGPT", "https://chatgpt.com/"], ["Claude", "https://claude.ai/new"],
    ["ChatGPT Desktop", "codex://threads/new"], ["Claude Desktop", "claude://claude.ai/new"],
  ] as const) {
    await page.evaluate(() => navigator.clipboard.writeText(""));
    const launch = launchers.getByRole("button", { name: "Open in " + name, exact: true });
    if (url.startsWith("https:")) {
      const popup = page.waitForEvent("popup");
      await launch.click();
      const other = await popup;
      await other.waitForLoadState();
      expect(other.url()).toBe(url);
      expect(await other.evaluate(() => !window.opener && !document.referrer)).toBe(true);
      await other.close();
      await page.bringToFront();
    } else {
      await launch.click();
      await expect(page.locator("body")).toHaveAttribute("data-launch", url);
    }
    await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.startsWith(request + "\n\n")).toBe(true);
    expect(copied).not.toContain("Private draft");
    if (!instructions) instructions = copied;
    expect(copied).toBe(instructions);
  }
  await prompt.fill("Change the title");
  await dialog.getByRole("button", { name: "Copy prompt" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(instructions.replace(request, "Change the title"));
  expect(opens).toBe(1);
  const code = instructions.match(/X-Reply-Code: (\w{24})/)![1];
  const exchange = await page.request.post("/api/v1/chat", { headers: { "X-Reply-Code": code } });
  const { source, replyToken } = await exchange.json();
  expect(source).toBe(privateText);
  const suggestion = "export default () => <h1>Proposed</h1>";
  await page.request.put("/api/v1/chat", { headers: { "X-Reply-Token": replyToken }, data: suggestion });
  await expect(page.getByLabel("Proposed file")).toHaveValue(suggestion);
  await expect(editor).toContainText("Private draft");
  await expect(launchers).toBeHidden();
  await page.getByRole("button", { name: "Apply to editor" }).click();
  await expect(dialog).toBeHidden();
  await expect(editor).toContainText("Proposed");
  await editor.press("ControlOrMeta+z");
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
    await expect(reader).toHaveURL(/\/edit\//);
    await expect(reader.locator(".cm-content")).toContainText("Edited estimate");
    const copy = await reader.request.get("/api/v1/artifacts/" + reader.url().split("/").pop());
    expect((await copy.json()).artifact).toMatchObject({ visibility: "private", forkedFrom: id, publishedHash: null });
    await page.goto(previewUrl);
    await expect(page.getByRole("link", { name: /Connect via MCP/ })).toBeVisible();
    await page.getByRole("button", { name: "View source" }).click();
    await expect(page.locator("pre")).toContainText("Edited estimate");
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page).toHaveURL(new RegExp("/edit/" + id));
    await expect(page.locator(".cm-content")).toContainText("Edited estimate");
    expect((await request.get("/api/v1/model", { headers })).status()).toBe(401);
    let loads = 0;
    reader.on("request", req => {
      if (new URL(req.url()).pathname === "/api/v1/artifacts/" + id + "/preview/" + draftHash) loads++;
    });
    await reader.goto("/m/" + id);
    await expect(reader.frameLocator("iframe").getByText("Published")).toBeVisible();
    expect(loads).toBe(1);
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
