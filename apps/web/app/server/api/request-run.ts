import { computation, fileIds } from "../../notebook/plan";
import { badRequest, handle, methodNotAllowed, readJson } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { notebooks } from "../store/notebooks";
import { DraftConflict } from "../store/store";
import { enqueue } from "./execution";

export async function requestRun(s: Services, owner: string, notebookId: string,
  { revision, workerId, target }: { revision: string; workerId: string; target?: string }) {
  const source = await notebooks(s.db, owner).read(notebookId);
  if (source.revision !== revision) throw new DraftConflict();
  let plan;
  try {
    plan = computation(source, target);
  } catch (error) { throw badRequest(error instanceof Error ? error.message : "Invalid notebook."); }
  if (!plan.steps.length) throw badRequest("Add a SQL or Python block to run on your worker.");
  const missing = await s.store.datasets.unavailable(fileIds(plan.inputs));
  if (missing.length) throw badRequest("Unavailable public file " + missing.join(", "));
  return enqueue(s, owner, workerId, { notebookId, revision, ...plan });
}

export function runApi(request: Request, s: Services, id: string) {
  return handle(async () => {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const { revision, workerId, target } = await readJson(request);
    if (typeof revision !== "string" || typeof workerId !== "string" ||
        (target !== undefined && (typeof target !== "string" || !target))) throw badRequest("Invalid run request.");
    return Response.json(await requestRun(s, user.id, id, { revision, workerId, target }), { status: 202 });
  });
}
