import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const formula = "votermodels/tap/votermodels";
const day = 86_400_000;

/** Served from apps/web/public/cli.json. Released CLIs read it, so only add fields. */
export type Policy = {
  /** Older versions offer to update. */
  suggested: string;
  /** This version and older ones refuse to run. Null blocks nothing. */
  eol: string | null;
};
type Saved = { policy?: Policy; declined?: { version: string; at: number } };

const isVersion = (v: unknown): v is string => typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v);

export function parsePolicy(value: unknown): Policy | undefined {
  const { suggested, eol } = (value ?? {}) as Partial<Policy>;
  if (isVersion(suggested) && (eol === null || isVersion(eol))) return { suggested, eol };
}

export function compare(a: string, b: string) {
  const [x, y] = [a, b].map(v => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Homebrew's own copy runs from <prefix>/Cellar/votermodels/<version>/bin. */
export function homebrewPrefix(executable: string) {
  return /^(.*)\/Cellar\/votermodels\/[^/]+\/bin\/votermodels$/.exec(executable)?.[1];
}

function ask(question: string) {
  return new Promise<boolean>(resolve => {
    const reader = createInterface({ input: process.stdin, output: process.stderr });
    const cancel = () => { console.error(); process.exit(130); };
    reader.once("SIGINT", cancel).once("close", cancel);
    reader.question(question, answer => {
      reader.off("close", cancel).close();
      resolve(/^(y|yes|)$/i.test(answer.trim()));
    });
  });
}

/** Update with Homebrew and return the new version, if it changed. */
function upgrade(prefix: string, version: string) {
  const brew = join(prefix, "bin", "brew");
  const io = { stdin: "inherit", stdout: 2, stderr: "inherit" } as const;
  // Homebrew only looks for new versions occasionally unless told to.
  if (Bun.spawnSync([brew, "update", "--quiet"], io).exitCode) return;
  if (Bun.spawnSync([brew, "upgrade", formula], io).exitCode) return;
  const installed = Bun.spawnSync([join(prefix, "bin", "votermodels"), "--version"]).stdout.toString().trim();
  return isVersion(installed) && compare(installed, version) > 0 ? installed : undefined;
}

type Options = {
  version: string; url: string; argv: string[]; json?: boolean;
  executable?: string; file?: string; interactive?: boolean; now?: number;
  confirm?: typeof ask; install?: typeof upgrade;
};

/** Ask the site whether this version may run. Returns the exit code when an
 * updated CLI ran the command instead, and throws when this version is blocked. */
export async function checkForUpdate({ version, url, argv, json,
  executable = process.execPath, file = join(homedir(), ".models", "update.json"),
  interactive = !json && !!process.stdin.isTTY && !!process.stderr.isTTY, now = Date.now(),
  confirm = ask, install = upgrade }: Options): Promise<number | undefined> {
  let saved: Saved = {};
  try { saved = JSON.parse(readFileSync(file, "utf8")) ?? {}; } catch { /* First run, or a damaged file. */ }
  const save = () => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(saved));
    } catch { /* The check still works without remembering anything. */ }
  };
  // Offline, the last answer still applies. Without one, let the command run.
  let policy = parsePolicy(saved.policy);
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(1500) });
    const latest = response.ok ? parsePolicy(await response.json()) : undefined;
    if (latest) {
      if (JSON.stringify(latest) !== JSON.stringify(policy)) { saved.policy = latest; save(); }
      policy = latest;
    }
  } catch { /* Offline or slow. */ }
  if (!policy) return;

  const blocked = policy.eol !== null && compare(version, policy.eol) <= 0;
  if (!blocked && compare(version, policy.suggested) >= 0) return;
  const prefix = homebrewPrefix(executable);
  const how = prefix ? "Run brew update && brew upgrade " + formula
    : "Get the latest from https://github.com/adriancasares/vm/releases";
  const problem = blocked ? "votermodels " + version + " is no longer supported."
    : "votermodels " + policy.suggested + " is available. You have " + version + ".";

  if (!interactive || !prefix) {
    if (blocked) throw Error(problem + " " + how);
    if (!json) console.error(problem + " " + how);
    return;
  }
  const declined = saved.declined;
  if (!blocked && declined?.version === policy.suggested && now - declined.at < day) return;
  if (!await confirm(problem + " Update now? [Y/n] ")) {
    if (blocked) throw Error("Update to keep using votermodels. " + how);
    saved.declined = { version: policy.suggested, at: now };
    save();
    return;
  }
  if (!install(prefix, version)) {
    if (blocked) throw Error("The update didn't finish. " + how);
    console.error("The update didn't finish. Continuing with " + version + ".");
    return;
  }
  const child = Bun.spawn([join(prefix, "bin", "votermodels"), ...argv], { stdio: ["inherit", "inherit", "inherit"] });
  // Ctrl+C reaches both processes. Let the updated one decide how to stop.
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill());
  return child.exited;
}
