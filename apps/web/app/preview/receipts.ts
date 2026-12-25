import type { CliReceipt, CliReview } from "@models/protocol";

const prefix = "models:publication:";
export function binding(account: string, path: string, mode: string, id?: string) {
  return prefix + JSON.stringify(id ? [account, path, mode, id] : [account, path, mode]);
}

export interface Copy {
  project: string;
  target?: string;
  mode: CliReview["mode"];
  notebookId: string;
  releaseId: string;
}

// Use only receipts from this account in this browser. Opening a
// publication should never contact the local daemon.
export function copies(account: string, location: { project: string } | { releaseId: string }): Copy[] {
  const result: Copy[] = [];
  let keys: string[];
  try { keys = Object.keys(localStorage); } catch { return result; }
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    try {
      const [owner, path, mode] = JSON.parse(key.slice(prefix.length));
      if (owner !== account || typeof path !== "string" || !["presentation", "full", "reproducible"].includes(mode)) continue;
      const match = /^(\/preview\/[a-z0-9-]+-[a-f0-9]{12})(?:\/([\w-]+(?:\.[\w-]+)?))?$/.exec(path);
      if (!match || ("project" in location && match[1] !== location.project)) continue;
      const receipt = JSON.parse(localStorage.getItem(key) ?? "null") as CliReceipt | null;
      if (!receipt || !/^[a-zA-Z0-9]{12}$/.test(receipt.id) || !/^[a-zA-Z0-9]{12}$/.test(receipt.notebookId)) continue;
      if ("releaseId" in location && receipt.id !== location.releaseId) continue;
      result.push({ project: match[1], target: match[2], mode, notebookId: receipt.notebookId, releaseId: receipt.id });
    } catch { /* Ignore malformed keys without hiding the remaining copies. */ }
  }
  return result;
}
