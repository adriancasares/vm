import { createHash } from "node:crypto";
import { z } from "zod";
import { badRequest, handle, methodNotAllowed, notFound, readJson, unauthorized } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { newId } from "../store/id";
import { notebooks } from "../store/notebooks";

export const notebookTokenPrefix = "mdl_agent_notebook_";
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const scopes = z.array(z.enum(["notebook:read", "notebook:edit", "run:request", "run:read"]))
  .min(1).max(4).refine(list => list.includes("notebook:read") && new Set(list).size === list.length);
const options = z.strictObject({ scopes, workerId: z.string().min(1).optional() });

export function notebookAccess(request: Request, s: Services, id: string) {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    await notebooks(s.db, user.id).read(id);
    if (request.method === "DELETE") {
      await s.db.deleteFrom("notebook_access").where("owner_id", "=", user.id).where("notebook_id", "=", id).execute();
      return new Response(null, { status: 204 });
    }
    if (request.method !== "POST") return methodNotAllowed("POST, DELETE");
    const input = options.safeParse(await readJson(request));
    if (!input.success) throw badRequest("Choose notebook:read and optional notebook:edit, run:request or run:read.");
    const { scopes, workerId } = input.data;
    if (scopes.includes("run:request")) {
      if (!workerId) throw badRequest("Select the worker that can receive run requests.");
      const worker = await s.db.selectFrom("personal_worker").select("id")
        .where("owner_id", "=", user.id).where("id", "=", workerId).executeTakeFirst();
      if (!worker) throw notFound("Worker unavailable.");
    }
    const token = notebookTokenPrefix + newId(48);
    const expires = Date.now() + 3_600_000;
    await s.db.deleteFrom("notebook_access").where("expires", "<=", Date.now()).execute();
    await s.db.insertInto("notebook_access").values({
      digest: digest(token), owner_id: user.id, notebook_id: id, expires,
      worker_id: scopes.includes("run:request") ? workerId! : null, scopes: JSON.stringify(scopes),
    }).execute();
    return Response.json({ token, expires }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  });
}

export async function notebookGrant(s: Services, token: string) {
  const row = await s.db.selectFrom("notebook_access").select(["notebook_id", "owner_id", "worker_id", "scopes"])
    .where("digest", "=", digest(token)).where("expires", ">", Date.now()).executeTakeFirst();
  if (!row) throw unauthorized("Invalid or expired notebook token.");
  return { id: row.notebook_id, owner: row.owner_id, workerId: row.worker_id, scopes: scopes.parse(JSON.parse(row.scopes)) };
}
