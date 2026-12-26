import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { TerminalPairing } from "./pairing.ts";
import { message, sha } from "./runner/plan.ts";
import { version } from "../package.json";
import { discover, invitation, listing, notebookUrl, origin, type Project } from "./project.ts";

export type Registration = { entry: string; canEdit?:boolean; canRun?:boolean; canPublish?:boolean };

export interface Listing {
  host: string;
  notebooks: { title: string; file: string; url: string; edit: boolean; run: boolean; publish: boolean;
    blocks: { id: string; kind: string; status: string; label: string; inputs: string[]; url: string }[] }[];
}
/** What paired browsers do, for the terminals serving that notebook. */
export type SessionEvent = { event: "paired" } | { event: "saved"; files: string[] } |
  { event: "run"; status: "started" | "completed" | "failed"; target?: string; error?: string } |
  { event: "published"; id: string; url: string; target?: string };
export type SessionMessage = SessionEvent |
  { event: "ready"; listing: Listing; path: string; fragment: string } |
  { event: "pairing"; code: string; url: string };

// Terminals and the service must come from the same build. Change the suffix
// whenever their messages change between releases.
const build = version + "/2";

function socketPath() {
  const dir = join(homedir(), ".models", "preview");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077))
    throw Error("Expected a private directory owned by this user at " + dir);
  return join(dir, "models-47834.sock");
}

const pidFile = (path: string) => path.replace(/\.sock$/, ".pid");

// Never put a pairing credential in the checkout. Copying a project and its
// preview ID must not copy access to the original project's daemon.
function access(project: Project, dir: string) {
  const file = join(dir, sha([origin, project.file, project.path]) + ".grant");
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    writeFileSync(file, crypto.randomUUID(), { flag: "wx", mode: 0o600 });
  }
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) || stat.size !== 36)
    throw Error("Invalid private pairing file.");
  const token = readFileSync(file, "utf8");
  if (!/^[a-f0-9-]{36}$/.test(token)) throw Error("Invalid pairing token.");
  return { token, invitations: [{ code: crypto.randomUUID(), expires: Date.now() + 600_000 }] };
}

// Called only after acquiring the one loopback port. A crashed daemon may
// have left its socket behind. stop(true) also ends current runs. The browser cannot register filesystem paths.
export function listen(projects: Project[], stop: (runs: boolean) => void, path = socketPath()) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) rmSync(path);
  const sessions = new Map<Socket, Project[]>();
  const challenges = new Map<string, TerminalPairing>();
  let closed = false;
  function refresh() {
    // Other terminals may still be disconnecting. Don't bring their notebooks back.
    if (closed) return;
    // A second terminal can opt into editing, running or publishing the same notebook.
    // Drop those permissions immediately when that terminal disconnects.
    const active = new Map<string,Project>();
    const notify = (path: string) => (event: SessionEvent) => {
      for (const [socket, group] of sessions) if (group.some(p => p.path === path)) socket.write(JSON.stringify({ event }) + "\n");
    };
    for (const group of sessions.values()) for (const p of group) {
      const prior = active.get(p.path);
      const access = p.access && { token: p.access.token, terminal: p.access.terminal ?? prior?.access?.terminal,
        invitations: [...p.access.invitations, ...(prior?.access?.invitations ?? [])] };
      active.set(p.path, { ...p, access, notify:notify(p.path), canEdit:p.canEdit || prior?.canEdit, canRun:p.canRun || prior?.canRun, canPublish:p.canPublish || prior?.canPublish });
    }
    projects.splice(0, projects.length, ...active.values());
    for (const key of challenges.keys()) if (!active.has(key)) challenges.delete(key);
  }
  function shutdown(runs = false) {
    if (closed) return;
    closed = true;
    projects.splice(0);
    server.close();
    stop(runs);
  }
  const server = createServer(socket => {
    clearTimeout(timer);
    sessions.set(socket, []);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      sessions.delete(socket);
      refresh();
      if (!sessions.size) shutdown();
    });
    const reader = createInterface({ input: socket });
    reader.on("error", () => socket.destroy());
    reader.once("line", line => {
      try {
        const { entry, canEdit, canRun, canPublish, host, codes, stop }: Registration & {host:string; codes?:boolean; stop?:boolean} = JSON.parse(line);
        if (stop) {
          for (const other of sessions.keys()) other.end(JSON.stringify(other === socket ? { stopping:true } : { stopped:true }) + "\n");
          shutdown(true);
          return;
        }
        if (host !== origin) throw Error("A preview for " + origin + " is still running. Run votermodels stop before switching to " + host + ".");
        const selected: Project[] = discover(entry, projects).map(p => ({ ...p, canEdit, canRun, canPublish, access: access(p, dirname(path)) }));
        // Read every notebook before sharing any of them.
        listing(selected);
        if (codes) for (const project of selected) {
          const pairing = challenges.get(project.path) ?? new TerminalPairing();
          challenges.set(project.path, pairing);
          project.access!.terminal = { pairing, print: code => {
            socket.write(JSON.stringify({ code, path:project.path }) + "\n");
          } };
        }
        sessions.set(socket, selected);
        refresh();
        // Another terminal may allow more on the same notebook. Report what applies.
        const active = selected.map(p => ({ ...projects.find(a => a.path === p.path)!, access:p.access }));
        socket.write(JSON.stringify({ version:build, listing:listing(active), path:selected[0].path, fragment: invitation(selected[0]) }) + "\n");
      } catch (error) {
        socket.end(JSON.stringify({ error: message(error) }) + "\n");
      }
    });
  });
  const timer = setTimeout(() => shutdown(), 2000);
  server.on("listening", () => writeFileSync(pidFile(path), String(process.pid), { mode: 0o600 }));
  server.on("close", () => rmSync(pidFile(path), { force: true }));
  return server.listen(path);
}

function connect(path: string) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = createConnection(path);
    socket.once("error", reject);
    socket.once("connect", () => resolve(socket));
  });
}

async function open(path: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      return await connect(path);
    } catch (error) {
      if (!missing(error)) throw error;
      if (!attempt) {
        const script = Bun.main.startsWith("/$bunfs/") ? [] : [Bun.main];
        const daemon = Bun.spawn([process.execPath, ...script, "--daemon"], {
          env: { ...process.env, MODELS_ORIGIN: origin },
          detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore",
        });
        daemon.unref();
      }
      await Bun.sleep(75);
    }
  }
  throw Error("Could not start the preview service. Check whether port 47834 is already in use.");
}

const missing = (error: unknown) => ["ENOENT", "ECONNREFUSED"].includes((error as NodeJS.ErrnoException).code ?? "");

/** Serve notebooks until finish() is called or votermodels stop runs. */
export async function register(request: Registration, handle: (message: SessionMessage, finish: () => void) => void) {
  const socket = await open(socketPath());
  return new Promise<"finished" | "stopped">((resolve, reject) => {
    const end = (result: "finished" | "stopped") => { resolve(result); socket.end(); };
    const fail = (error: Error) => { reject(error); socket.destroy(); };
    // Keeping this socket open is the lease. Ctrl+C or a crash releases it.
    socket.on("close", () => reject(Error("The preview service stopped. Run the command again to reconnect.")));
    socket.on("error", () => socket.destroy());
    const reader = createInterface({ input: socket });
    reader.on("error", () => socket.destroy());
    reader.on("line", line => {
      try {
        const { version: running, listing, error, path, fragment, code, event, stopped } = JSON.parse(line);
        if (stopped) return end("stopped");
        if (error) return fail(Error(error));
        if (event) return handle(event, () => end("finished"));
        if (code) return handle({ event: "pairing", code, url: notebookUrl(path) }, () => end("finished"));
        // An upgrade replaces the binary but not a preview service already running.
        if (running !== build) return fail(Error("A different version of votermodels (" + (running ?? "older") + ") is still running. Run votermodels stop, then try again."));
        handle({ event: "ready", listing, path, fragment }, () => end("finished"));
      } catch (error) { fail(error as Error); }
    });
    socket.write(JSON.stringify({ ...request, host:origin, codes:true }) + "\n");
  });
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// Find the service by the private socket it holds, which also works for older
// versions. Check the process before trusting a number that could be reused.
function servicePid(path: string) {
  const run = (...cmd: string[]) => Bun.which(cmd[0]) ? Bun.spawnSync(cmd, { stderr: "ignore" }).stdout.toString() : "";
  const saved = existsSync(pidFile(path)) ? readFileSync(pidFile(path), "utf8") : "";
  for (const text of [...run("lsof", "-t", path).split("\n"), saved]) {
    const pid = Number(text);
    if (!Number.isSafeInteger(pid) || pid < 2 || pid === process.pid) continue;
    const [uid, ...command] = run("ps", "-o", "uid=,command=", "-p", String(pid)).trim().split(/\s+/);
    if (Number(uid) === process.getuid?.() && command.at(-1) === "--daemon") return pid;
  }
}

/** End the preview service. Ask first, then force it if it doesn't answer. */
export async function stopService(path = socketPath()): Promise<"idle" | "stopped" | "forced"> {
  const pid = servicePid(path);
  const socket = await connect(path).catch(error => { if (missing(error)) return; throw error; });
  if (!socket && !pid) return "idle";
  let agreed = false;
  if (socket) {
    socket.on("error", () => {});
    socket.write(JSON.stringify({ stop:true }) + "\n");
    agreed = await Promise.race([Bun.sleep(1500).then(() => false), new Promise<boolean>(resolve => {
      const reader = createInterface({ input: socket });
      reader.on("error", () => resolve(false));
      reader.once("line", line => resolve(line === '{"stopping":true}'));
      reader.once("close", () => resolve(false));
    })]);
    socket.destroy();
  }
  const gone = async (ms: number) => {
    for (const end = Date.now() + ms; pid && alive(pid);) { if (Date.now() > end) return false; await Bun.sleep(25); }
    return true;
  };
  if (!pid) {
    if (agreed) return "stopped";
    throw Error("The preview service isn't answering and its process wasn't found. Close whatever is using port 47834.");
  }
  if (agreed && await gone(2000)) return "stopped";
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    // The service leads its own process group, which includes running notebooks.
    try { process.kill(-pid, signal); } catch { try { process.kill(pid, signal); } catch { /* Already gone. */ } }
    if (await gone(1500)) return "forced";
  }
  throw Error("Couldn't stop the preview service, process " + pid + ".");
}
