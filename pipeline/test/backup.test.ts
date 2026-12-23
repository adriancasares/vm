import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const digest = createHash("sha256").update("pinned").digest("hex");
let bin: string;
beforeEach(() => { bin = mkdtempSync(join(tmpdir(), "models-backup-")); });
afterEach(() => rmSync(bin, { recursive: true }));

/** Stand in for curl and Wrangler, so the test never uses the network or an account. */
function download(curl: string, backup: string) {
  writeFileSync(join(bin, "curl"), "#!/bin/sh\n" + curl, { mode: 0o755 });
  writeFileSync(join(bin, "pnpm"), `#!/bin/sh\nwhile [ "$1" != --file ]; do shift; done\n${backup}`, { mode: 0o755 });
  return spawnSync("python3", ["-B", "-c",
    "import sys, backup; sys.stdout.buffer.write(backup.download('https://example.com/a', sys.argv[1], 1, 0))", digest], {
    cwd: resolve(import.meta.dirname, "../sources"), encoding: "utf8",
    env: { ...process.env, PATH: bin + ":" + process.env.PATH },
  });
}

it("uses the source without touching the backup while it matches the pin", () => {
  const run = download("printf pinned", "exit 9");
  expect([run.status, run.stdout, run.stderr]).toEqual([0, "pinned", ""]);
});

it.each([["unavailable", "exit 22"], ["changed", "printf newer"]])("restores the pinned bytes when a source is %s", (problem, curl) => {
  const run = download(curl, 'printf pinned > "$2"');
  expect([run.status, run.stdout]).toEqual([0, "pinned"]);
  expect(run.stderr).toContain("Source " + problem);
});

it("fails when the backup is missing or damaged", () => {
  expect(download("exit 22", "echo missing >&2; exit 1").stderr).toContain("No backup of " + digest);
  const damaged = download("exit 22", 'printf other > "$2"');
  expect(damaged.status).toBe(1);
  expect(damaged.stderr).toContain("is damaged");
});
