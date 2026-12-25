import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ParamSchema } from "@models/protocol";
import { discover } from "./project.ts";
import { parseParams, parseSize, screenshot, settle } from "./screenshot.ts";

const schema: ParamSchema[] = [
  { name: "swing", kind: "number", default: 0, min: -10, max: 10, step: 0.5 },
  { name: "labels", kind: "boolean", default: true },
  { name: "year", kind: "enum", default: "2024", options: ["2020", "2024"] },
];

test("controls and sizes are checked before the picture is taken", () => {
  expect(parseParams(["swing=-2.5", "labels=false", "year=2020"], schema)).toEqual({ swing: -2.5, labels: false, year: "2020" });
  for (const [pair, message] of [["swing=0.3", "steps of 0.5"], ["swing=", "-10 to 10"], ["labels=yes", "true or false"],
    ["year=1999", "2020, 2024"], ["other=1", "swing, labels, year"], ["=1", "name=value"]])
    expect(() => parseParams([pair], schema)).toThrow(message);
  expect(parseSize("1200x800")).toEqual({ width: 1200, height: 800 });
  for (const size of ["1200", "50x800", "9000x800", "x"]) expect(() => parseSize(size)).toThrow("--size");
});

test("a picture settles once it stops changing", async () => {
  const run = async (frames: string[], limit = 32) => {
    let i = 0;
    const { image, settled } = await settle(async () => Buffer.from(frames[Math.min(i++, frames.length - 1)]), async () => {}, limit);
    return [image.toString(), settled];
  };
  expect(await run(["loading", "map"])).toEqual(["map", true]);
  // Two matching pictures aren't enough. Data may still be on its way.
  expect(await run(["loading", "loading", "map"])).toEqual(["map", true]);
  expect(await run(["a", "b", "c", "d"], 3)).toEqual(["d", false]);
});

// A real browser against a stand-in host and sandbox. The stand-in sandbox
// speaks the preview protocol without the SDK, which needs a build.
const frame = `<body style="margin:0"><script>
addEventListener("message", ({ data, ports: [port] }) => {
  if (data !== "connect") return;
  port.onmessage = ({ data }) => {
    if (data.type === "preview") {
      const code = Object.values(data.draft.files)[0];
      console.log("rows", data.localTable?.rows.length ?? 0);
      if (code.includes("broken")) return port.postMessage({ v: 1, type: "error", requestId: 1, message: "broken model" });
      port.postMessage({ v: 1, type: "ready", requestId: 1, paramsSchema: ${JSON.stringify(schema)} });
      if (code.includes("blocked")) port.postMessage({ v: 1, type: "error", requestId: 1, message: "Load failed" });
      if (code.includes("late")) port.postMessage({ v: 1, type: "error", requestId: 1, message: "late failure" });
    }
    if (data.type === "params") document.body.style.background = data.values.year === "2020" ? "red" : "blue";
  };
  port.postMessage({ v: 1, type: "booted" });
});
</script>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: req => new URL(req.url).pathname === "/frame"
  ? new Response(frame, { headers: { "Content-Type": "text/html" } }) : Response.json({ ok: true }) });
const dir = realpathSync(mkdtempSync(join(tmpdir(), "models-shot-")));
afterAll(() => { server.stop(true); rmSync(dir, { recursive: true, force: true }); });

test.skipIf(process.platform !== "darwin")("an artifact renders with its table and controls, and failures save nothing", async () => {
  const site = { host: server.url.origin, sandbox: server.url.origin };
  writeFileSync(join(dir, "votes.json"), '[{"n":1},{"n":2}]');
  writeFileSync(join(dir, "study.notebook.md"), ['```input id="votes" ref="local/votes.json"', "```",
    ...["view", "broken", "late", "blocked"].flatMap(id => ['```tsx id="' + id + '" inputs=["votes"]', `export default () => "${id}";`, "```"]),
    '```tsx id="syntax"', "export default () => <p>;", "```"].join("\n"));
  const [project] = discover(dir);
  const base = await screenshot(project, { target: "view", size: "300x200" }, site);
  expect(base).toMatchObject({ experimental: true, target: "view", settled: true, console: ["log rows 2"], warnings: [], params: schema,
    image: join(dir, ".models/screenshots/study-view.png") });
  const png = readFileSync(base.image!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16) / png.readUInt32BE(20)).toBe(1.5);
  const red = await screenshot(project, { target: "view", size: "300x200", params: ["year=2020"], out: join(dir, "red.png") }, site);
  expect(readFileSync(red.image!).equals(png)).toBe(false);

  for (const [target, error] of [["broken", "broken model"], ["late", "late failure"], ["syntax", "model.tsx"]]) {
    const result = await screenshot(project, { target, out: join(dir, target + ".png") }, site);
    expect(result).toMatchObject({ image: null, error: expect.stringContaining(error) });
    expect(existsSync(join(dir, target + ".png"))).toBe(false);
  }
  expect((await screenshot(project, { target: "blocked" }, site)).warnings).toEqual([expect.stringContaining("--browser chrome")]);
  await expect(screenshot(project, {}, site)).rejects.toThrow("--target view or broken or late or blocked or syntax");
  await expect(screenshot(project, { target: "votes" }, site)).rejects.toThrow("No artifact named votes");
}, 30_000);
