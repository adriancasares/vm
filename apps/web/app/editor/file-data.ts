// The authenticated app's @models/data entry point. The standalone
// playground has no private file access and still uses the regular SDK.
export * from "@models/data";
import { readArrowTable } from "@models/data";
import { parseTable, type TableInput } from "../lib/table";

export { parseTable };

const host = document.getElementById("root")!.dataset.parentOrigin;
async function load(id: string, ticket?: string) {
  const response = await fetch(host + "/api/v1/inputs/" + id, {
    credentials: "omit", method: ticket ? "POST" : "GET", body: ticket,
  }).catch(() => null);
  if (!response?.ok) throw Error("Dataset unavailable. Check access or select your file again.");
  if (response.headers.get("X-Table-Format") === "arrow") {
    return readArrowTable(new Uint8Array(await response.arrayBuffer()));
  }
  return parseTable("table." + response.headers.get("X-Table-Format"), await response.arrayBuffer());
}

export function publicTable(id: string) {
  if (!/^[a-zA-Z0-9]{12}$/.test(id)) throw Error("Invalid public dataset ID.");
  return load(id);
}

let selected: Promise<TableInput> | undefined;
export function selectedTable() {
  const local = globalThis.__models?.localTable;
  if (local) return Promise.resolve({ columns: local.columns ?? Object.keys(local.rows[0] ?? {}), rows: local.rows, total: local.total });
  const ticket = new URLSearchParams(location.hash.slice(1)).get("input");
  if (!ticket) return Promise.resolve(null);
  return selected ??= load("selected", ticket);
}
