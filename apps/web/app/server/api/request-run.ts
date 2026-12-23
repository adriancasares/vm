import { computation, hostedInput, inputRefs, type InputStatus } from "../../notebook/plan";
import { badRequest, handle, methodNotAllowed, readJson } from "../http";
import { resolveDataset } from "../publications";
import type { Services } from "../services";
import { requireUser } from "../session";
import { notebooks } from "../store/notebooks";
import { DraftConflict } from "../store/store";
import { enqueue } from "./execution";

/** Resolve each unique hosted input once, including all aliases following the same release. */
export async function checkInputs(s: Services, owner: string | undefined, refs: string[]): Promise<InputStatus> {
  if (refs.length > 64) throw badRequest("Use at most 64 inputs.");
  const inputs = [...new Set(refs)].map(ref => {
    const parsed = hostedInput(ref);
    if (!parsed) throw badRequest("Invalid input reference.");
    return { ref, ...parsed };
  });
  const missing = await s.store.datasets.unavailable(inputs.filter(i => i.kind === "files").map(i => i.id), owner);
  const status: InputStatus = {};
  await Promise.all(inputs.map(async ({ ref, id, kind, version }) => {
    if (kind === "files") {
      status[ref] = missing.includes(id) ? null : "files/" + id + "@1";
    } else {
      const found = await resolveDataset(s, owner, id, version, kind === "frozen" ? "frozen" : undefined);
      status[ref] = found ? kind + "/" + id + "@" + found.version : null;
    }
  }));
  return status;
}

export async function requestRun(s: Services, owner: string, notebookId: string,
  { revision, workerId, target }: { revision: string; workerId: string; target?: string }) {
  const source = await notebooks(s.db, owner).read(notebookId);
  if (source.revision !== revision) throw new DraftConflict();
  let plan;
  try {
    plan = computation(source, target);
  } catch (error) { throw badRequest(error instanceof Error ? error.message : "Invalid notebook."); }
  if (!plan.steps.length) throw badRequest("Add a table input, SQL or Python block to run on your worker.");
  const status = await checkInputs(s, owner, inputRefs(plan.inputs));
  for (const [alias, ref] of Object.entries(plan.inputs)) {
    if (!hostedInput(ref)) continue;
    const pinned = status[ref];
    if (!pinned) throw badRequest("Unavailable input " + ref);
    plan.inputs[alias] = pinned;
  }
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
