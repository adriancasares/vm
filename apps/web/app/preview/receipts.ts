import type { CliReceipt, CliReview } from "@models/protocol";

const prefix = "models:publication:";
export function binding(account: string, path: string, mode: string) {
  return prefix + JSON.stringify([account, path, mode]);
}

export function prior(account: string, path: string, mode: string): CliReceipt | undefined {
  try {
    const text = localStorage.getItem(binding(account, path, mode));
    if (text) return JSON.parse(text);
  } catch { /* Storage may be disabled. */ }
}

export interface Copy {
  project: string;
  target?: string;
  mode: CliReview["mode"];
  notebookId: string;
  releaseId: string;
}

// Use only receipts from this account in this browser. Neither opening the
// switcher nor viewing a hosted copy should contact the local daemon.
export function copies(account: string, location: { project: string } | { notebookId: string }): Copy[] {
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
      const receipt = prior(account, path, mode);
      if (!receipt || !/^[a-zA-Z0-9]{12}$/.test(receipt.id) || !/^[a-zA-Z0-9]{12}$/.test(receipt.notebookId)) continue;
      if ("notebookId" in location && receipt.notebookId !== location.notebookId) continue;
      result.push({ project: match[1], target: match[2], mode, notebookId: receipt.notebookId, releaseId: receipt.id });
    } catch { /* Ignore malformed keys without hiding the remaining copies. */ }
  }
  return result;
}
