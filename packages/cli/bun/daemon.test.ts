import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { listen } from "./daemon";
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

  async function open(name: string) {
    const socket = createConnection(socketPath);
    clients.push(socket);
    socket.write(JSON.stringify({ entry: join(dir, name), host:origin }) + "\n");
    const [data] = await once(socket, "data");
    const { report } = JSON.parse(data.toString());
    const url = new URL(report.split("\n").find((line:string) => line.includes("/preview/")).trim());
    return { socket, path:url.pathname, code:url.hash.slice(6) };
  }

  try {
    for (const name of ["A", "B"]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "same.notebook.md"),
        '# Same\n\n```tsx id="view"\nexport default () => "' + name + '";\n```');
    }
    const [a, b, duplicate] = await Promise.all([open("A"), open("B"), open("A")]);
    expect(a.path).toBe(duplicate.path);
    expect(a.path).not.toBe(b.path);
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
    a.socket.destroy();
    await Bun.sleep(20);
    expect((await (await get(a.path)).json() as {source:string}).source).toContain('"A"');
    duplicate.socket.destroy();
    for (let i = 0; i < 50 && projects.length > 1; i++) await Bun.sleep(10);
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
