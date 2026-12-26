import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  expect(models("--help").out).toContain("models <command>");
  expect(models("dev", "--help").out).toContain("--read-only");
  expect(models("help", "dev")).toEqual(models("dev", "-h"));
  const fails = (args: string[], text: string) => {
    const { exitCode, err } = models(...args);
    expect(exitCode).toBe(1);
    expect(err).toContain(text);
    expect(err.split("\n")).toHaveLength(1);
    expect(err).not.toContain("\x1b");
  };
  fails(["runn"], "Unknown command runn");
  fails(["run", "--bogus"], "Unknown option '--bogus'. Run models --help");
  fails(["dev", "--allow-edit"], "--allow-edit is no longer needed");
  fails(["run", "--read-only"], "doesn't accept --read-only");
  fails(["run", "a", "b"], "takes one path");
  fails(["run", "missing.notebook.md"], "No file or folder at missing.notebook.md");
  fails(["run"], "No notebooks in");
  writeFileSync(join(dir, "notes.md"), "# Notes");
  fails(["run", "notes.md"], "notes.md is not a notebook");
  writeFileSync(join(dir, "one.notebook.md"), '# One\n\n```sql id="n"\nselect 1 as n\n```');
  fails(["run"], "run models trust");
  fails(["dev"], "run models trust");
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
