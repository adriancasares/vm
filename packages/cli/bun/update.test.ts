import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkForUpdate, compare, homebrewPrefix, parsePolicy } from "./update.ts";
import { version } from "../package.json";

const dir = mkdtempSync(join(tmpdir(), "models-update-"));
let body = "", file = "", n = 0;
const server = Bun.serve({ port: 0, fetch: () => new Response(body) });
const notices = spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => { file = join(dir, n++ + ".json"); notices.mockClear(); });
afterAll(() => { server.stop(true); notices.mockRestore(); rmSync(dir, { recursive: true, force: true }); });

const url = server.url.href;
const executable = "/opt/homebrew/Cellar/votermodels/0.1.0/bin/votermodels";
const policy = (suggested: string, eol: string | null = null) => { body = JSON.stringify({ suggested, eol }); };
function check(options: Partial<Parameters<typeof checkForUpdate>[0]> = {}) {
  return checkForUpdate({ version: "0.1.0", url, argv: ["run"], executable, file, interactive: true,
    confirm: async () => { throw Error("Asked"); }, install: () => { throw Error("Installed"); }, ...options });
}

test("compares versions by number and accepts only well-formed policies", () => {
  expect(compare("0.10.0", "0.9.9")).toBeGreaterThan(0);
  expect(compare("1.0.0", "1.0.0")).toBe(0);
  expect(parsePolicy({ suggested: "0.1.0", eol: null, extra: 1 })).toEqual({ suggested: "0.1.0", eol: null });
  for (const bad of [null, [], "x", {}, { suggested: "0.1.0" }, { suggested: "0.1", eol: null }, { suggested: "0.1.0", eol: "all" }])
    expect(parsePolicy(bad)).toBeUndefined();
  expect(homebrewPrefix(executable)).toBe("/opt/homebrew");
  expect(homebrewPrefix("/Users/me/votermodels")).toBeUndefined();
});

test("a current version runs without a question, and so does one facing a broken answer", async () => {
  policy("0.1.0", "0.0.9");
  expect(await check()).toBeUndefined();
  for (const broken of ["<html>", "{}", ""]) { body = broken; expect(await check({ file: file + "x" })).toBeUndefined(); }
  expect(notices).not.toHaveBeenCalled();
});

test("a suggested update asks once a day and again for a newer version", async () => {
  policy("0.2.0");
  let asked = 0;
  const confirm = async (question: string) => { asked++; expect(question).toContain("0.2.0 is available"); return false; };
  await check({ confirm, now: 0 });
  await check({ confirm, now: 1000 });
  expect(asked).toBe(1);
  await check({ confirm, now: 86_400_001 });
  expect(asked).toBe(2);
  policy("0.3.0");
  await check({ confirm: async () => { asked++; return false; }, now: 86_400_002 });
  expect(asked).toBe(3);
});

test("scripts and other installs get a notice, and JSON output stays quiet", async () => {
  policy("0.2.0");
  await check({ interactive: false });
  await check({ executable: "/tmp/votermodels" });
  expect(notices).toHaveBeenCalledTimes(2);
  await check({ interactive: false, json: true });
  expect(notices).toHaveBeenCalledTimes(2);
});

test("an unsupported version stops everywhere, even offline or after saying no", async () => {
  policy("0.2.0", "0.1.0");
  await expect(check({ interactive: false, json: true })).rejects.toThrow("no longer supported");
  await expect(check({ confirm: async () => false })).rejects.toThrow("Update to keep using");
  await expect(check({ confirm: async () => true, install: () => undefined })).rejects.toThrow("didn't finish");
  const offline = "http://127.0.0.1:1/";
  await expect(check({ url: offline, interactive: false })).rejects.toThrow("no longer supported");
  // Lifting the block takes effect at the next successful check.
  policy("0.1.0");
  await check();
  await check({ url: offline });
});

test("offline with no earlier answer, commands still run", async () => {
  expect(await check({ url: "http://127.0.0.1:1/" })).toBeUndefined();
});

test("a failed optional update continues with the current version", async () => {
  policy("0.2.0");
  expect(await check({ confirm: async () => true, install: () => undefined })).toBeUndefined();
  expect(notices.mock.calls.flat().join()).toContain("Continuing with 0.1.0");
});

// A mistake in this file could stop every installed CLI.
test("the published policy suggests a version that exists and never blocks it", () => {
  const published = parsePolicy(JSON.parse(readFileSync(join(import.meta.dir, "../../../apps/web/public/cli.json"), "utf8")))!;
  expect(published).toBeDefined();
  expect(compare(published.suggested, version)).toBeLessThanOrEqual(0);
  if (published.eol) expect(compare(published.eol, published.suggested)).toBeLessThan(0);
});
