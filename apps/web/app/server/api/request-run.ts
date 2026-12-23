import { parseNotebook } from "@models/notebook";
import { createHash } from "node:crypto";
import { clearTables, sweep, workingSet } from "../store/retained";
import { computation, intermediates, inputRefs, localRunMessage } from "../../notebook/plan";
import { badRequest, handle, methodNotAllowed, readJson } from "../http";
import { checkInputs } from "../inputs";
import type { Services } from "../services";
import { requireUser } from "../session";
import { notebooks } from "../store/notebooks";
import { DraftConflict } from "../store/store";
import { enqueue } from "./execution";

export { checkInputs, inputDetails } from "../inputs";

export async function requestRun(s: Services, owner: string, notebookId: string,
  { revision, workerId, target, keepAll }: { revision: string; workerId: string; target?: string; keepAll?: boolean }) {
  const source = await notebooks(s.db, owner).read(notebookId);
  if (source.revision !== revision) throw new DraftConflict();
  let plan;
  try {
    // Every run request passes through here, including agents and targeted runs.
    if (parseNotebook(source.files[source.entry]).run === "local") throw Error(localRunMessage);
    plan = computation(source, target);
  } catch (error) { throw badRequest(error instanceof Error ? error.message : "Invalid notebook."); }
  if (keepAll && !target) delete plan.omit;
  if (!plan.steps.length) throw badRequest("Add a table input, SQL or Python block to run on your worker.");
  const status = await checkInputs(s, owner, inputRefs(plan.inputs));
  for (const [alias, ref] of Object.entries(plan.inputs)) {
    const pinned = status[ref];
    if (!pinned) throw badRequest("Unavailable input " + ref);
    plan.inputs[alias] = pinned;
  }
  return enqueue(s, owner, workerId, { notebookId, revision, ...plan, ...(!target && { replaceAll: true }) });
}

/** Only the owner's browser can explicitly clear results. Recompute the
 * selection from the saved document and check the exact preview on commit. */
async function clear(s: Services, owner: string, id: string, revision: string, target: string, review: unknown) {
  const source = await notebooks(s.db, owner).read(id);
  if (source.revision !== revision) throw new DraftConflict("Save or reload before clearing results.");
  let doc;
  try { doc = parseNotebook(source.files[source.entry]); }
  catch { throw badRequest("Fix notebook errors before clearing results."); }
  if (!doc.blocks.some(b => b.language === "clear" && b.id === target)) throw badRequest("Choose a clear block.");
  const names = new Set(intermediates(doc, target));
  const current = await workingSet(s.db, s.artifacts, owner, id);
  const selected = current.tables.filter(t => names.has(t.name));
  const fingerprint = createHash("sha256").update(JSON.stringify([id, revision, target, current.version, selected])).digest("hex");
  if (review === undefined) {
    return Response.json({ review: fingerprint, names: [...new Set(selected.map(t => t.name))],
      bytes: selected.reduce((n, t) => n + t.bytes, 0) });
  }
  if (review !== fingerprint) throw new DraftConflict("Results changed. Review the tables again.");
  await sweep(s.db, s.artifacts, owner, id);
  if (selected.length) {
    await clearTables(s.db, owner, id, revision, current, current.tables.filter(t => !names.has(t.name)));
    s.events?.publish(owner, { notebook: id });
    await sweep(s.db, s.artifacts, owner, id);
  }
  return new Response(null, { status: 204 });
}

export function runApi(request: Request, s: Services, id: string) {
  return handle(async () => {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const { revision, workerId, target, action, review, keepAll } = await readJson(request);
    if (action === "clear" && typeof revision === "string" && typeof target === "string") {
      return clear(s, user.id, id, revision, target, review);
    }
    if (typeof revision !== "string" || typeof workerId !== "string" ||
        (target !== undefined && (typeof target !== "string" || !target))) throw badRequest("Invalid run request.");
    return Response.json(await requestRun(s, user.id, id, { revision, workerId, target, keepAll: keepAll === true }), { status: 202 });
  });
}
