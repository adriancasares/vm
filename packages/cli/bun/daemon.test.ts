import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TerminalPairing } from "./pairing";
import { listen, stopService } from "./daemon";
import { serve } from "./cli";
import { origin, type Project } from "./project";

test("one server keeps independent previews until their last client exits", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mp-"));
  const socketPath = join(dir, "test.sock");
  const clients: Socket[] = [];
  const projects: Project[] = [];
  const http = serve(projects, 0);
  const control = listen(projects, () => http.stop(true), socketPath);
  await once(control, "listening");

  async function open(name: string, canEdit = false) {
    const socket = createConnection(socketPath);
    clients.push(socket);
    socket.write(JSON.stringify({ entry: join(dir, name), host:origin, codes:true, canEdit }) + "\n");
    const [data] = await once(socket, "data");
    const url = new URL(JSON.parse(data.toString()).listing.notebooks[0].url);
    return { socket, path:url.pathname.replace("/notebook/local/", "/preview/"), code:url.hash.slice(6) };
  }

  try {
    for (const name of ["A", "B"]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "same.notebook.md"),
        '# Same\n\n```tsx id="view"\nexport default () => "' + name + '";\n```');
    }
    const [a, b, duplicate] = await Promise.all([open("A", true), open("B"), open("A")]);
    expect(a.path).toBe(duplicate.path);
    expect(a.path).not.toBe(b.path);
    const list = (host = origin, method = "GET") => fetch(new URL("/projects", http.url), { method, headers:{ Origin:host } });
    expect((await (await list()).json() as string[]).sort()).toEqual([a.path, b.path].sort());
    expect((await list("https://example.org")).status).toBe(403);
    expect((await list(origin, "POST")).status).toBe(405);
    async function pair({ path, code }: typeof a) {
      const response = await fetch(new URL("/pair?path=" + path, http.url), {
        method: "POST", headers: { Origin: origin, Authorization: "Bearer " + code },
      });
      const { grant, nonce } = await response.json() as {grant:string; nonce:string};
      return { Origin: origin, Authorization: "Bearer " + createHmac("sha256",grant).update(nonce).digest("hex") };
    }
    const headersA = await pair(a);
    const headersB = await pair(b);
    const get = (path: string, headers = headersA) => fetch(new URL("/artifact?path=" + path + "/view", http.url), { headers });
    expect((await get(b.path)).status).toBe(403);
    expect((await get(a.path, headersB)).status).toBe(403);
    expect(projects.find(p => p.path === a.path)?.canEdit).toBe(true);
    a.socket.destroy();
    for (let i = 0; i < 50 && projects.some(p => p.canEdit); i++) await Bun.sleep(10);
    expect(projects.some(p => p.canEdit)).toBe(false);
    const request = (path: string, host = origin) => fetch(new URL("/pair-code?path=" + path, http.url),
      { method:"POST", headers:{ Origin:host } });
    expect((await request(a.path, "https://example.org")).status).toBe(403);
    expect((await request(a.path + "/view")).status).toBe(404);
    const message = once(duplicate.socket, "data");
    const issued = await request(a.path);
    expect(issued.status).toBe(204);
    expect(await issued.text()).toBe("");
    const { code, path } = JSON.parse((await message)[0].toString());
    expect(path).toBe(a.path);
    expect(code).toMatch(/^\d{8}$/);
    expect((await request(a.path)).status).toBe(429);
    const redeem = (project: string) => fetch(new URL("/pair?path=" + project, http.url),
      { method:"POST", headers:{ Origin:origin, Authorization:"Bearer " + code } });
    expect((await redeem(b.path)).status).toBe(403);
    expect((await redeem(a.path)).status).toBe(200);
    expect((await redeem(a.path)).status).toBe(403);
    expect(await pair(duplicate)).toEqual(headersA);
    expect((await (await get(a.path)).json() as {source:string}).source).toContain('"A"');
    duplicate.socket.destroy();
    for (let i = 0; i < 50 && projects.length > 1; i++) await Bun.sleep(10);
    expect(await (await list()).json()).toEqual([b.path]);
    expect((await get(a.path)).status).toBe(403);
    expect((await (await get(b.path, headersB)).json() as {source:string}).source).toContain('"B"');
    expect((await open("A")).path).toBe(a.path);
    expect((await get(a.path)).status).toBe(200);
  } finally {
    for (const client of clients) client.destroy();
    await once(control, "close");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a preview service left running by another version is named, not used", async () => {
  const home = mkdtempSync(join(tmpdir(), "mp-"));
  const folder = join(home, ".models", "preview");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "a.notebook.md"), "# A");
  // What a release without version reporting answers.
  const old = createServer(socket => socket.once("data", () =>
    socket.write(JSON.stringify({ report: "old report", path: "/preview/a-0123456789ab", fragment: "#pair=x" }) + "\n")));
  old.listen(join(folder, "models-47834.sock"));
  await once(old, "listening");
  try {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "open", "a.notebook.md", "--trust"],
      { cwd: home, env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stderr).text()).toContain("different version of votermodels (older) is still running. Run votermodels stop");
    expect(await new Response(child.stdout).text()).toBe("");
  } finally {
    old.close();
    rmSync(home, { recursive: true, force: true });
  }
}, 10000);

test("stop ends every session at once, and forces a service that ignores it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mp-"));
  const socketPath = join(dir, "test.sock");
  try {
    expect(await stopService(socketPath)).toBe("idle");
    writeFileSync(join(dir, "a.notebook.md"), "# A");
    const projects: Project[] = [];
    const http = serve(projects, 0);
    const control = listen(projects, () => http.stop(true), socketPath);
    await once(control, "listening");
    // This terminal is slow to hang up, so the one asking to stop disconnects first.
    const client = createConnection({ path: socketPath, allowHalfOpen: true });
    client.write(JSON.stringify({ entry: dir, host: origin }) + "\n");
    await once(client, "data");
    const told = once(client, "data"), closed = once(control, "close");
    expect(await stopService(socketPath)).toBe("stopped");
    expect(JSON.parse((await told)[0].toString())).toEqual({ stopped: true });
    await Bun.sleep(100);
    expect(projects).toEqual([]);
    client.end();
    await closed;
    expect(projects).toEqual([]);

    // Holds the socket, never answers and shrugs off SIGTERM, like a hung service.
    const hung = Bun.spawn([process.execPath, "-e", `process.on("SIGTERM", () => {});
      require("node:net").createServer(() => {}).listen(process.argv.at(-2), () => console.log("ready"))`, socketPath, "--daemon"],
      { stdout: "pipe", detached: true });
    try {
      await hung.stdout.getReader().read();
      // A process that isn't the service must survive, even if its number was saved.
      writeFileSync(socketPath.replace(".sock", ".pid"), String(process.ppid));
      expect(await stopService(socketPath)).toBe("forced");
      expect(await hung.exited).not.toBe(0);
      process.kill(process.ppid, 0);
    } finally { hung.kill("SIGKILL"); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15000);

test("terminal codes expire, throttle requests and cap failed attempts", () => {
  const pairing = new TerminalPairing();
  let code = "";
  const print = (value: string) => { code = value; };
  expect(pairing.request(print, 0)).toBe(true);
  expect(pairing.request(print, 29_999)).toBe(false);
  expect(pairing.redeem(code, 120_000)).toBe(false);
  expect(pairing.request(print, 120_000)).toBe(true);
  const wrong = code === "00000000" ? "11111111" : "00000000";
  for (let i = 0; i < 5; i++) expect(pairing.redeem(wrong, 120_001)).toBe(false);
  expect(pairing.redeem(code, 120_002)).toBe(false);
  expect(pairing.request(print, 150_000)).toBe(true);
  expect(pairing.redeem(code, 150_001)).toBe(true);
  expect(pairing.redeem(code, 150_002)).toBe(false);
});
