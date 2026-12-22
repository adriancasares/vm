import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { devSignIn } from "../app/server/api/dev";
import { createApiKey, listKeys, revokeKey } from "../app/server/api/keys";
import { mcp } from "../app/server/api/mcp";
import { modelApi } from "../app/server/api/model";
import { createServices, type BlobBucket, type Services } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const run = promisify(execFile);

it("connects Claude desktop to a local host with a revocable token", async () => {
  const db = dialects.sqlite();
  await migrateToLatest(db);
  let s: Services;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await mcp(new Request(origin + req.url, {
      method: req.method, headers: req.headers as Record<string, string>, body: Buffer.concat(chunks),
    }), s);
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.writeHead(response.status).end(await response.text());
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const dir = mkdtempSync(join(tmpdir(), "models-claude-"));
  try {
    s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {} as BlobBucket);
    const signIn = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId: "desktop" }) }), s);
    const headers = { cookie: signIn.headers.getSetCookie().map(c => c.split(";")[0]).join("; ") };
    const request = (method: string, body?: object) => new Request(origin, { method, headers, body: body && JSON.stringify(body) });
    const created = await createApiKey(request("POST", { scope: "workspace", name: "Claude desktop" }), s);
    expect(created.status).toBe(201);
    const { id, key, expiresAt } = await created.json() as { id: string; key: string; expiresAt: number };
    expect(expiresAt).toBeGreaterThan(Date.now() + 80 * 86400_000);
    expect(await listKeys(request("GET"), s)).toEqual([expect.objectContaining({ id, scope: "account", notebooks: true })]);
    expect((await modelApi(new Request(origin, { headers: { authorization: "Bearer " + key } }), s)).status).toBe(401);
    expect((await createApiKey(request("POST", { scope: "workspace", name: "x", artifactId: "y" }), s)).status).toBe(400);

    const config = join(dir, "config.json");
    const setup = (token: string) => run(process.execPath, ["scripts/claude-desktop.mjs", "--host", origin, "--config", config],
      { env: { ...process.env, MODELS_TOKEN: token } });
    const before = JSON.stringify({ preferences: { theme: "dark" }, mcpServers: { other: { command: "x" } } });
    writeFileSync(config, before);
    await expect(setup("mdl_agent_mcp_wrong")).rejects.toThrow(/expired or was revoked/);
    expect(readFileSync(config, "utf8")).toBe(before);
    await setup(key);
    const saved = JSON.parse(readFileSync(config, "utf8"));
    expect(saved).toMatchObject({ preferences: { theme: "dark" }, mcpServers: { other: { command: "x" } } });
    expect(statSync(config).mode & 0o777).toBe(0o600);
    expect(readFileSync(config + ".models-backup", "utf8")).toBe(before);
    writeFileSync(config, "{ broken");
    await expect(setup(key)).rejects.toThrow();
    expect(readFileSync(config, "utf8")).toBe("{ broken");

    const { command, args, env } = saved.mcpServers["models-local"];
    const bridge = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"] });
    const replies = createInterface({ input: bridge.stdout })[Symbol.asyncIterator]();
    const ask = async (message: object) => {
      bridge.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
      return JSON.parse((await replies.next()).value!);
    };
    const params = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } };
    expect(await ask({ id: 0, method: "initialize", params })).toMatchObject({ id: 0, result: { serverInfo: { name: "models" } } });
    bridge.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const { result } = await ask({ id: 1, method: "tools/list" });
    expect(result.tools.map((t: { name: string }) => t.name)).toContain("edit_notebook_file");
    expect((await revokeKey(request("DELETE", { id }), s)).status).toBe(204);
    expect(await ask({ id: 2, method: "tools/list" })).toMatchObject({ id: 2, error: { message: expect.stringContaining("revoked") } });
    bridge.stdin.end();
    await once(bridge, "exit");
  } finally {
    server.close();
    rmSync(dir, { recursive: true });
    await db.destroy();
  }
});
