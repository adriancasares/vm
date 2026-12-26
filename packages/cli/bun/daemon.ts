import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { TerminalPairing } from "./pairing.ts";
import { message, sha } from "./runner/plan.ts";
import { version } from "../package.json";
import { discover, invitation, notebookUrl, origin, outputs, type Project } from "./project.ts";

type Registration = { entry: string; canEdit?:boolean; canRun?:boolean; canPublish?:boolean };

function socketPath() {
  const dir = join(homedir(), ".models", "preview");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077))
    throw Error("Expected a private directory owned by this user at " + dir);
  return join(dir, "models-47834.sock");
}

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
// have left its socket behind. The browser cannot register filesystem paths.
export function listen(projects: Project[], stop: () => void, path = socketPath()) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) rmSync(path);
  const sessions = new Map<Socket, Project[]>();
  const challenges = new Map<string, TerminalPairing>();
  function refresh() {
    // A second terminal can opt into editing, running or publishing the same notebook.
    // Drop those permissions immediately when that terminal disconnects.
    const active = new Map<string,Project>();
    for (const group of sessions.values()) for (const p of group) {
      const prior = active.get(p.path);
      const access = p.access && { token: p.access.token, terminal: p.access.terminal ?? prior?.access?.terminal,
        invitations: [...p.access.invitations, ...(prior?.access?.invitations ?? [])] };
      active.set(p.path, { ...p, access, canEdit:p.canEdit || prior?.canEdit, canRun:p.canRun || prior?.canRun, canPublish:p.canPublish || prior?.canPublish });
    }
    projects.splice(0, projects.length, ...active.values());
    for (const key of challenges.keys()) if (!active.has(key)) challenges.delete(key);
  }
  function shutdown() {
    server.close();
    stop();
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
        const { entry, canEdit, canRun, canPublish, host, codes }: Registration & {host:string; codes?:boolean} = JSON.parse(line);
        if (host !== origin) throw Error("Stop the existing " + origin + " preview with Ctrl+C before switching to " + host + ".");
        const selected: Project[] = discover(entry, projects).map(p => ({ ...p, canEdit, canRun, canPublish, access: access(p, dirname(path)) }));
        const report = outputs(selected);
        if (codes) for (const project of selected) {
          const pairing = challenges.get(project.path) ?? new TerminalPairing();
          challenges.set(project.path, pairing);
          project.access!.terminal = { pairing, print: code => {
            socket.write(JSON.stringify({ code, path:project.path }) + "\n");
          } };
        }
        sessions.set(socket, selected);
        refresh();
        socket.write(JSON.stringify({ version, report, canEdit, path:selected[0].path, fragment: invitation(selected[0]) }) + "\n");
      } catch (error) {
        socket.end(JSON.stringify({ error: message(error) }) + "\n");
      }
    });
  });
  const timer = setTimeout(shutdown, 2000);
  return server.listen(path);
}

function connect(path: string) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = createConnection(path);
    socket.once("error", reject);
    socket.once("connect", () => resolve(socket));
  });
}

export async function register(request: Registration, ready:(report:string, path:string, fragment:string)=>void) {
  const path = socketPath();
  for (let attempt = 0; attempt < 40; attempt++) {
    let socket;
    try {
      socket = await connect(path);
    } catch (error) {
      if (!["ENOENT", "ECONNREFUSED"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      if (!attempt) {
        const script = Bun.main.startsWith("/$bunfs/") ? [] : [Bun.main];
        const daemon = Bun.spawn([process.execPath, ...script, "--daemon"], {
          env: { ...process.env, MODELS_ORIGIN: origin },
          detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore",
        });
        daemon.unref();
      }
      await Bun.sleep(75);
      continue;
    }
    // Keeping this socket open is the lease. Ctrl+C or a crash releases it.
    socket.on("close", () => {
      console.error("Preview service stopped. Start the command again to reconnect.");
      process.exitCode = 1;
    });
    const reader = createInterface({ input: socket });
    reader.on("error", () => socket.destroy());
    reader.on("line", line => {
      const { version: running, report, canEdit, error, path, fragment, code } = JSON.parse(line);
      if (code) {
        console.error("\nPairing requested for " + notebookUrl(path) +
          "\nPairing code  " + code + "\nExpires in 2 minutes. Only enter it on " + origin + " if you requested it.\n");
        return;
      }
      if (error) {
        console.error(error);
        process.exit(1);
      }
      // An upgrade replaces the binary but not a preview service already running.
      if (running !== version) {
        console.error("A different version of votermodels (" + (running ?? "older") + ") is still running. " +
          "Press Ctrl+C in your other votermodels terminals, then try again.");
        process.exit(1);
      }
      if (!fragment || (request.canEdit && !canEdit)) throw Error("Stop the old preview service and try again.");
      ready(report,path,fragment);
    });
    socket.write(JSON.stringify({ ...request, host:origin, codes:true }) + "\n");
    return;
  }
  throw Error("Could not start the preview service. Check whether port 47834 is already in use.");
}
