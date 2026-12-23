import { hostedInput, type InputDetails } from "../notebook/plan";
import { badRequest } from "./http";
import { resolveDataset } from "./publications";
import type { Services } from "./services";

/** Resolve each unique hosted input once, including all aliases following the same release. */
export async function inputDetails(s: Services, owner: string | undefined, refs: string[]): Promise<InputDetails> {
  if (refs.length > 64) throw badRequest("Use at most 64 inputs.");
  const inputs = [...new Set(refs)].map(ref => {
    const parsed = hostedInput(ref);
    if (!parsed) throw badRequest("Invalid input reference.");
    return { ref, ...parsed };
  });
  const files = await s.store.datasets.visibleNames(inputs.filter(i => i.kind === "files").map(i => i.id), owner);
  const details: InputDetails = { status: {}, labels: {} };
  await Promise.all(inputs.map(async ({ ref, id, kind, version }) => {
    if (kind === "files") {
      const name = files.get(id);
      details.status[ref] = name ? "files/" + id + "@1" : null;
      if (name) details.labels[ref] = name;
    } else {
      const found = await resolveDataset(s, owner, id, version, kind === "frozen" ? "frozen" : undefined);
      details.status[ref] = found ? kind + "/" + id + "@" + found.version : null;
      if (found?.title) details.labels[ref] = found.title;
    }
  }));
  return details;
}

export async function checkInputs(s: Services, owner: string | undefined, refs: string[]) {
  return (await inputDetails(s, owner, refs)).status;
}
