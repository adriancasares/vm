import { readFileSync } from "node:fs";
import type { Race } from "../callthemap/index.ts";

type Counts = [unit: string, dem: number, rep: number, other: number];
export interface Supplement {
  id: string;
  sources: string[];
  rows: Counts[];
  separate: Counts[];
}

export function readSupplements() {
  const results = new Map<string, Supplement>();
  const input = readFileSync(new URL("counts.jsonl", import.meta.url), "utf8");
  for (const line of input.trim().split(/\r?\n/)) {
    const data: Supplement = JSON.parse(line);
    if (results.has(data.id) || !data.sources.length || !data.rows.length) throw Error("Invalid supplement " + data.id);
    results.set(data.id, data);
  }
  return results;
}

// No votes were tabulated for the unopposed winner. Preserve the outcome
// separately from the numeric tables, including the source of that decision.
export const unopposed = {
  id: "FL-10", candidate: "Maxwell Frost", party: "D",
  source: "https://dos.elections.myflorida.com/candidates/CanList.asp?OfficeGroup=ALL&StatusCode=ALL&cboSortBy=Name&elecID=20261103-GEN",
};

export function supplementRace(race: Race, data: Supplement) {
  if (race.id !== data.id) throw Error("Mismatched supplement " + data.id);
  const counties = new Map<string, Race["counties"][number]>();
  for (const row of race.counties) {
    // Alaska's 02901…02940 represent state House districts. Match only
    // when the direct state file independently reproduces each district total.
    const id = race.state === "AK" ? row[0].replace(/^029(\d\d)$/, "02-HD$1") : row[0];
    if (counties.has(id)) throw Error("Duplicate original unit " + id);
    counties.set(id, row);
  }
  const seen = new Set<string>();
  for (const [id, dem, rep, other] of data.rows) {
    const original = counties.get(id);
    const total = dem + rep + other;
    if (seen.has(id) || (original && original[6] !== total)) throw Error(`${race.id}: conflicting returns for ${id}`);
    seen.add(id);
    counties.set(id, [id, "D", dem, "R", rep, other, total, original?.[7] ?? ""]);
  }
  // Only these explicit source buckets can contribute outside county geometry.
  const separate = data.separate.map(([unit, dem, rep, other]) => {
    const allowed = race.state === "AK" ? "HD99" : race.state === "RI" ? "Federal" : null;
    if (unit !== allowed || seen.has(unit) || ![dem, rep, other].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw Error("Invalid non-county return for " + race.id);
    }
    seen.add(unit);
    return { unit, dem, rep, other, total: dem + rep + other };
  });
  return { ...race, counties: [...counties.values()], separate };
}
