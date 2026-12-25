import type { CliManifest, CliReview } from "@models/protocol";

export function bytes(n: number) {
  if (n < 1000) return n === 1 ? "1 byte" : n + " bytes";
  if (n < 1_000_000) return Number((n / 1000).toFixed(1)) + " KB";
  return Number((n / 1_000_000).toFixed(1)) + " MB";
}

export async function inventory(plan: CliReview, previous?: CliManifest) {
  const files = await Promise.all(Object.entries(plan.source.files).map(async ([name, text]) => {
    const data = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest("SHA-256", data);
    const sha256 = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
    return { name, bytes: data.length, sha256 };
  }));
  const entries = [
    ...files.map(file => ({ ...file, kind: "files" as const })),
    ...plan.tables.map(table => ({ ...table, kind: "tables" as const })),
  ].map(item => {
    const before = previous?.[item.kind][item.name];
    const change = before === undefined ? "New" : before === item.sha256 ? "Unchanged" : "Changed";
    return { ...item, change };
  });
  const removed = previous ? (["files", "tables"] as const).flatMap(kind =>
    Object.keys(previous[kind]).filter(name => !entries.some(e => e.kind === kind && e.name === name))) : [];
  return { entries, removed, total: entries.reduce((sum, item) => sum + item.bytes, 0) };
}

export type Reviewed = Awaited<ReturnType<typeof inventory>> & { plan: CliReview };
