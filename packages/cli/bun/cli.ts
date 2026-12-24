import { command } from "./commands.ts";
import { action } from "./actions.ts";
import { listen } from "./daemon.ts";
import { origin, resource, type Project } from "./project.ts";
export { origin };

export function serve(projects: Project[], port = 47834) {
  const token = crypto.randomUUID();
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: false,
    idleTimeout: 120,
    maxRequestBodySize: 4096,
    fetch(request, server) {
      const url = new URL(request.url);
      if (request.headers.get("origin") !== origin || url.host !== server.url.host ||
          !["/artifact","/pair","/run","/plan","/part"].includes(url.pathname)) return new Response(null, { status: 403 });

      const headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST",
        "Cache-Control": "no-store",
      };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      if (url.pathname === "/pair") {
        const path = url.searchParams.get("path");
        if (path && !projects.some(p => path === p.path || path.startsWith(p.path + "/")))
          return new Response(null, { status: 503, headers });
        return request.method === "POST"
          ? new Response(token, { headers })
          : new Response(null, { status: 405, headers });
      }
      if (request.headers.get("authorization") !== "Bearer " + token)
        return new Response(null, { status: 403, headers });

      if (url.pathname !== "/artifact") {
        server.timeout(request,0);
        return action(request, url.pathname, projects, headers);
      }
      if (request.method !== "GET") return new Response(null, {status:405, headers});
      const path = url.searchParams.get("path") ?? "/";
      try {
        const project = projects.find(p => path === p.path || path.startsWith(p.path + "/"));
        if (!project) return new Response(null, { status: 503, headers });
        const result = resource(projects, path);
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
