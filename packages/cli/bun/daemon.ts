import { lstatSync, mkdirSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { discover, origin, outputs, type Project } from "./project.ts";

type Registration = { entry: string; canRun?:boolean; canPublish?:boolean };

function socketPath() {
  const dir = join(homedir(), ".models", "preview");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077))
    throw Error("Expected a private directory owned by this user at " + dir);
  return join(dir, "models-47834.sock");
}

// Called only after acquiring the one loopback port. A crashed daemon may
// have left its socket behind. The browser cannot register filesystem paths.
export function listen(projects: Project[], stop: () => void, path = socketPath()) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) rmSync(path);
  const sessions = new Map<Socket, Project[]>();
  function refresh() {
    // A second terminal can opt into running or publishing the same notebook.
    // Drop those permissions immediately when that terminal disconnects.
    const active = new Map<string,Project>();
    for (const group of sessions.values()) for (const p of group) {
      const prior = active.get(p.path);
      active.set(p.path, { ...p, canRun:p.canRun || prior?.canRun, canPublish:p.canPublish || prior?.canPublish });
    }
    projects.splice(0, projects.length, ...active.values());
  }
  const idle = () => setTimeout(() => {
    server.close();
    stop();
  }, 2000);
  const server = createServer(socket => {
    clearTimeout(timer);
    sessions.set(socket, []);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      sessions.delete(socket);
      refresh();
      if (!sessions.size) timer = idle();
    });
    const reader = createInterface({ input: socket });
    reader.on("error", () => socket.destroy());
    reader.once("line", line => {
      try {
        const { entry, canRun, canPublish, host }: Registration & {host:string} = JSON.parse(line);
        if (host !== origin) throw Error("Stop the existing " + origin + " preview before switching MODELS_ORIGIN.");
        const selected = discover(entry, projects).map(p => ({ ...p,canRun,canPublish }));
        const report = outputs(selected);
        sessions.set(socket, selected);
        refresh();
        socket.write(JSON.stringify({ report, path:selected[0].path }) + "\n");
      } catch (error) {
        socket.end(JSON.stringify({ error: String(error) }) + "\n");
      }
    });
  });
  let timer = idle();
  return server.listen(path);
}

function connect(path: string) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = createConnection(path);
    socket.once("error", reject);
    socket.once("connect", () => resolve(socket));
  });
}

export async function register(request: Registration, ready:(report:string, path:string)=>void) {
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
    reader.once("line", line => {
      const { report, error, path } = JSON.parse(line);
      if (error) {
        console.error(error);
        process.exit(1);
      }
      ready(report,path);
    });
    socket.write(JSON.stringify({ ...request, host:origin }) + "\n");
    return;
  }
  throw Error("Could not start the preview service. Check whether port 47834 is already in use.");
}
