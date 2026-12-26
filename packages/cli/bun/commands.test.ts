import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { serve } from "./cli.ts";
import { listen } from "./daemon.ts";
import type { Project } from "./project.ts";
import { version } from "../package.json";

// Reuse downloaded Python and packages from the real home.
const uv = (kind: string) => Bun.which("uv") ? Bun.spawnSync(["uv", kind, "dir"]).stdout.toString().trim() : "";
const shared = { UV_CACHE_DIR: uv("cache"), UV_PYTHON_INSTALL_DIR: uv("python") };
const cli = join(import.meta.dir, "cli.ts");
let home: string, dir: string;
beforeAll(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "models-commands-")));
  dir = join(home, "work");
  mkdirSync(dir);
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

// Every command gets its own home, so tests never touch real settings.
function models(...args: string[]) {
  const { MODELS_ORIGIN, ...env } = process.env;
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, cli, ...args], { cwd: dir, env: { ...env, ...shared, HOME: home, FORCE_COLOR: "1" } });
  return { exitCode, out: stdout.toString().trim(), err: stderr.toString().trim() };
}
const json = (...args: string[]) => JSON.parse(models(...args, "--json").out);

test("version, help and mistakes give one clear line and the right exit code", () => {
  for (const arg of ["--version", "-v", "version"]) expect(models(arg)).toEqual({ exitCode: 0, out: version, err: "" });
  expect(models("--help").out).toContain("votermodels <command>");
  expect(models("open", "--help").out).toContain("--read-only");
  expect(models("help", "open")).toEqual(models("open", "-h"));
  const fails = (args: string[], text: string) => {
    const { exitCode, err } = models(...args);
    expect(exitCode).toBe(1);
    expect(err).toContain(text);
    expect(err.split("\n")).toHaveLength(1);
    expect(err).not.toContain("\x1b");
  };
  fails(["runn"], "Unknown command runn");
  fails(["run", "--bogus"], "Unknown option '--bogus'. Run votermodels --help");
  fails(["open", "--allow-edit"], "--allow-edit is no longer needed");
  fails(["run", "--read-only"], "doesn't accept --read-only");
  fails(["run", "a", "b"], "takes one path");
  fails(["run", "missing.notebook.md"], "No file or folder at missing.notebook.md");
  fails(["run"], "No notebooks in");
  writeFileSync(join(dir, "notes.md"), "# Notes");
  fails(["run", "notes.md"], "notes.md is not a notebook");
  writeFileSync(join(dir, "one.notebook.md"), '# One\n\n```sql id="n"\nselect 1 as n\n```');
  fails(["run"], "run votermodels trust");
  fails(["open"], "run votermodels trust");
  fails(["dev"], "votermodels dev is now votermodels open");
  fails(["preview", "one.notebook.md"], "votermodels preview is now votermodels screenshot");
  writeFileSync(join(dir, "two.notebook.md"), "# Study");
  fails(["run"], "Choose one notebook to run: one.notebook.md, two.notebook.md");
}, 20000);

test("piped output is plain and JSON stays on stdout, including errors and progress", () => {
  const refused = models("run", "one.notebook.md", "--json");
  expect(refused).toMatchObject({ exitCode: 1, err: "" });
  expect(JSON.parse(refused.out)).toEqual({ code: "untrusted", error: expect.stringContaining(dir) });
  expect(json("trust")).toEqual({ path: dir, trusted: true });
  const run = models("run", "one.notebook.md", "--json");
  expect(JSON.parse(run.out)).toMatchObject({ status: "completed", outputs: { n: { rows: 1 } } });
  expect(run.err).toContain("n  completed");
  const plain = models("run", "one.notebook.md");
  expect(plain.out).toBe("n  current · 1 rows · cached");
  expect(plain.err).toContain("n  cached");
  expect(plain.out + plain.err).not.toContain("\x1b");
  expect(json("untrust")).toEqual({ path: dir, trusted: false, removed: true });
  expect(json("run", "one.notebook.md").code).toBe("untrusted");
}, 30000);

test("config changes the default site and keeps the rest of the file", () => {
  const file = join(home, ".models", "config.toml");
  expect(json("config").env).toMatchObject({ value: "production", source: "default" });
  writeFileSync(file, "# mine\nenv = \"production\"\n");
  expect(json("config", "set", "env", "local").env).toEqual({ value: "local", origin: "http://localhost:2700", source: "config" });
  expect(readFileSync(file, "utf8")).toBe("env = \"local\"\n# mine\n");
  expect(models("publish", "two.notebook.md", "--dry-run").out).toContain("http://localhost:2700");
  expect(models("publish", "two.notebook.md", "--dry-run", "--env", "production").out).toContain("https://votermodels.com");
  expect(models("config", "set", "env", "staging").err).toContain("local or production");
  expect(json("config", "unset", "env").env.source).toBe("default");
  writeFileSync(file, "env = 3\n");
  expect(models("config").err).toContain("Set env to");
  expect(json("config", "set", "env", "local").env.value).toBe("local");
}, 20000);

test("publish leaves the choices to the browser, then exits with the page link", async () => {
  const folder = join(home, ".models", "preview");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const projects: Project[] = [];
  const http = serve(projects, 0);
  const control = listen(projects, () => http.stop(true), join(folder, "models-47834.sock"));
  await once(control, "listening");
  const { MODELS_ORIGIN, ...env } = process.env;
  const start = (...flags: string[]) => Bun.spawn([process.execPath, cli, "publish", "two.notebook.md", "--env", "production", "--no-open", ...flags],
    { cwd: dir, env: { ...env, HOME: home }, stdout: "pipe", stderr: "pipe" });
  const children = [start("--json"), start("--visibility", "unlisted")];
  const url = "https://votermodels.com/m/AbCdEf123456";
  for (let i = 0; i < 200 && !(projects[0]?.access && projects[0].access.invitations.length === 2); i++) await Bun.sleep(25);
  await Bun.sleep(100);
  projects[0].notify!({ event: "published", id: "AbCdEf123456", url });
  const [json, plain] = await Promise.all(children.map(child => new Response(child.stdout).text()));
  expect(await Promise.all(children.map(child => child.exited))).toEqual([0, 0]);
  const [asked, done] = json.trim().split("\n").map(line => JSON.parse(line));
  expect(asked).toEqual({ event: "awaiting_review", title: "Study", mode: "presentation", visibility: "private", url: expect.stringContaining("#pair=") });
  expect(done).toEqual({ event: "published", id: "AbCdEf123456", url });
  expect(plain).toContain("choose what to share");
  expect(plain).toContain("Starting with unlisted");
  // A finished list would suggest the choice was already made.
  expect(plain).not.toContain("bytes");
  expect(plain).toEndWith("Published  " + url + "\n");
}, 15000);
