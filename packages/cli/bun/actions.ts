import { destinations, remember } from "./destinations.ts";
import { EditConflict, editRequestLimit, saveEdits } from "./edit.ts";
import { execute, verify } from "./execution.ts";
import { origin, type Project } from "./project.ts";
import { message } from "./runner/plan.ts";
import { prepare, part, type Options } from "./publish.ts";

const jsonError = (error:unknown,headers:Record<string,string>,status=400) =>
  Response.json({error:error instanceof Error ? error.message : String(error)},{headers,status});

// Mutation endpoints are available only for the exact notebook a local
// command opted into. Browser requests never supply paths to local files.
export async function action(request:Request, route:string, project:Project, headers:Record<string,string>, active: () => boolean) {
  try {
    if (route === "/edit") {
      if (!project.canEdit) return jsonError("Run votermodels open without --read-only to edit.", headers, 403);
      if (request.method !== "POST" || request.headers.get("content-type") !== "application/json" ||
          Number(request.headers.get("content-length")) > editRequestLimit) throw Error("Expected notebook edits.");
      const { path, revision, changes } = await request.json() as Record<string, unknown>;
      if (path !== project.path || !active()) return jsonError("Editing permission expired.", headers, 403);
      const saved = saveEdits(project, revision, changes);
      project.notify?.({ event: "saved", files: Object.keys(changes as object) });
      return Response.json(saved, { headers });
    }
    if (request.method !== "POST" || request.headers.get("content-type") !== "application/json" ||
        Number(request.headers.get("content-length")) > 4096) throw Error("Expected a small JSON request.");
    const {path,id,mode,visibility,verify:replay,name,offset,length} = await request.json() as Options &
      {path:string; id:string; verify?:boolean; name:string; offset:number; length:number};
    if (typeof path !== "string") throw Error("Missing path.");
    const allowed = route === "/run" ? project.canRun : project.canPublish;
    if (!active() || !allowed || (path !== project.path && !path.startsWith(project.path + "/")))
      return jsonError("Run votermodels open without --read-only to " + (route === "/run" ? "run code." : "publish."),headers,403);
    const target = path === project.path ? undefined : path.slice(project.path.length + 1);
    if (target !== undefined && !/^[\w-]+(\.[\w-]+)?$/.test(target)) throw Error("Invalid notebook target.");
    if (route === "/run") {
      if (replay && target) throw Error("Verification requires a full run.");
      project.notify?.({ event: "run", status: "started", target });
      try {
        const result = await execute(project,{target});
        if (replay === true) await verify(project, () => {});
        project.notify?.({ event: "run", status: "completed", target });
        return Response.json({message:result.status},{headers});
      } catch (error) {
        project.notify?.({ event: "run", status: "failed", target, error: message(error) });
        throw error;
      }
    }
    if (route === "/destinations") return Response.json(destinations(project), { headers });
    if (route === "/remember") {
      if (typeof id !== "string" || !/^[a-zA-Z0-9]{12}$/.test(id)) throw Error("Invalid publication.");
      // The page is already live, even if models.toml can't be updated.
      try { remember(project, id, target); }
      finally { project.notify?.({ event: "published", id, url: origin + "/m/" + id, target }); }
      return new Response(null, { status: 204, headers });
    }
    const options:Options = {target,mode,visibility};
    if (route === "/plan") return Response.json((await prepare(project,options)).review,{headers});
    if (route !== "/part" || typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) throw Error("Review a plan first.");
    const bytes = await part(project, options, id, name, offset, length);
    return new Response(bytes, {headers:{...headers,"Content-Type":"application/octet-stream"}});
  } catch (error) { return jsonError(error,headers,error instanceof EditConflict ? 409 : 400); }
}
