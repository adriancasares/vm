import { createHmac } from "node:crypto";
import { command } from "./commands.ts";
import { editRequestLimit } from "./edit.ts";
import { action } from "./actions.ts";
import { listen } from "./daemon.ts";
import { origin, resource, type Project } from "./project.ts";
export { origin };

export function serve(projects: Project[], port = 47834) {
  // Reconnect with a daemon-specific credential. The browser never sends the
  // persistent grant to a process that takes this port after the daemon exits.
  const nonce = crypto.randomUUID();
  const bearer = (key: string) => "Bearer " + createHmac("sha256", key).update(nonce).digest("hex");
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: false,
    idleTimeout: 120,
    maxRequestBodySize: editRequestLimit,
    fetch(request, server) {
      const url = new URL(request.url);
      if (request.headers.get("origin") !== origin || url.host !== server.url.host ||
          !["/projects","/artifact","/pair","/pair-code","/edit","/run","/plan","/part"].includes(url.pathname)) return new Response(null, { status: 403 });

      const headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST",
        "Cache-Control": "no-store",
      };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      const path = url.searchParams.get("path") ?? "";
      const auth = request.headers.get("authorization");
      // Lets the site find running previews. Routes include a slug of the
      // title. File paths and contents still require pairing.
      if (url.pathname === "/projects") {
        if (request.method !== "GET") return new Response(null, { status:405, headers });
        return Response.json(projects.map(p => p.path), { headers });
      }
      if (url.pathname === "/pair-code") {
        if (request.method !== "POST") return new Response(null, { status:405, headers });
        const terminal = projects.find(p => p.path === path)?.access?.terminal;
        if (!terminal) return new Response(null, { status:404, headers });
        const issued = terminal.pairing.request(terminal.print);
        return new Response(null, { status: issued ? 204 : 429, headers });
      }
      if (url.pathname === "/pair") {
        if (request.method !== "POST") return new Response(null, { status: 405, headers });
        if (!auth) return Response.json({ nonce }, { headers });
        const access = projects.find(p => p.path === path)?.access;
        if (access?.terminal && /^Bearer [0-9]{8}$/.test(auth)) {
          if (!access.terminal.pairing.redeem(auth.slice(7))) return new Response(null, { status:403, headers });
          return Response.json({ nonce, grant:access.token }, { headers });
        }
        const invite = access?.invitations.find(i => i.code && auth === "Bearer " + i.code);
        if (!access || !invite || invite.expires < Date.now()) return new Response(null, { status: 403, headers });
        invite.code = "";
        return Response.json({ nonce, grant: access.token }, { headers });
      }
      const project = projects.find(p => p.access && auth === bearer(p.access.token));
      if (!project) return new Response(null, { status: 403, headers });
      if (url.pathname !== "/artifact") {
        if (url.pathname !== "/edit") server.timeout(request,0);
        return action(request, url.pathname, project, headers, () => projects.includes(project));
      }
      if (request.method !== "GET") return new Response(null, {status:405, headers});
      if (path !== project.path && !path.startsWith(project.path + "/"))
        return new Response(null, { status: 403, headers });
      try {
        const result = resource([project], path);
        if (!result) return new Response(null, { status: 404, headers });
        const id = Bun.hash(JSON.stringify(result)).toString(16);
        if (id === url.searchParams.get("since")) return new Response(null, { status: 204, headers });
        return Response.json({ ...result, id }, { headers });
      } catch (error) {
        return Response.json({ id: "error", error: String(error) }, { headers });
      }
    },
  });
}

if (import.meta.main) {
  try {
    if (Bun.argv[2] === "--daemon") {
      const projects: Project[] = [];
      const server = serve(projects);
      listen(projects, () => server.stop(true));
    } else await command(Bun.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(Bun.argv.includes("--json") ? JSON.stringify({error:message}) : message);
    process.exit(1);
  }
}
