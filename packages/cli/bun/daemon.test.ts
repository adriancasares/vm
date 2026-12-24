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
    const path = new URL(report.split("\n").find((line:string) => line.includes("/preview/")).trim()).pathname;
    return { socket, path };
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
    const pair = await fetch(new URL("/pair", http.url), { method: "POST", headers: { Origin: origin } });
    const headers = { Origin: origin, Authorization: "Bearer " + await pair.text() };
    const get = (path: string) => fetch(new URL("/artifact?path=" + path + "/view", http.url), { headers });
    a.socket.destroy();
    await Bun.sleep(20);
    expect((await (await get(a.path)).json() as {source:string}).source).toContain('"A"');
    duplicate.socket.destroy();
    for (let i = 0; i < 50 && projects.length > 1; i++) await Bun.sleep(10);
    expect((await get(a.path)).status).toBe(503);
    expect((await (await get(b.path)).json() as {source:string}).source).toContain('"B"');
    expect((await open("A")).path).toBe(a.path);
    expect((await get(a.path)).status).toBe(200);
  } finally {
    for (const client of clients) client.destroy();
    await once(control, "close");
    rmSync(dir, { recursive: true, force: true });
  }
});
