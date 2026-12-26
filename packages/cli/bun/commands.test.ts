import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";

const cli = join(import.meta.dir, "cli.ts");
function models(cwd: string, ...args: string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, cli, ...args], { cwd });
  return { exitCode, out: stdout.toString().trim(), err: stderr.toString().trim() };
}

test("version, help and mistakes give one clear line and the right exit code", () => {
  const dir = mkdtempSync(join(tmpdir(), "models-commands-"));
  try {
    for (const arg of ["--version", "-v", "version"]) expect(models(dir, arg)).toEqual({ exitCode: 0, out: version, err: "" });
    expect(models(dir, "--help").exitCode).toBe(0);
    const fails = (args: string[], text: string) => {
      const { exitCode, err } = models(dir, ...args);
      expect(exitCode).toBe(1);
      expect(err).toContain(text);
      expect(err.split("\n")).toHaveLength(1);
    };
    fails(["runn"], "Unknown command runn");
    fails(["run", "--bogus"], "Unknown option '--bogus'. Run votermodels --help");
    fails(["run", "--allow-edit"], "doesn't accept --allow-edit");
    fails(["run", "a", "b"], "takes one path");
    fails(["run", "missing.notebook.md"], "No file or folder at missing.notebook.md");
    fails(["run"], "No notebooks in");
    writeFileSync(join(dir, "notes.md"), "# Notes");
    fails(["run", "notes.md"], "notes.md is not a notebook");
    for (const name of ["one", "two"]) writeFileSync(join(dir, name + ".notebook.md"), "# Study");
    fails(["run"], "Choose one notebook to run: one.notebook.md, two.notebook.md");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15000);
