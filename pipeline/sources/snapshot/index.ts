import { execFileSync } from "node:child_process";
import { tableFromIPC } from "@uwdata/flechette";
import type { TableFragment } from "../contract.ts";
import { voteTable, type Votes } from "../votes.ts";

const snapshot = "6e6b7bcba61ea830fa13fd1baa1b6c134d2e1a03";

// Regression totals from this exact snapshot, not independent certification.
const totals = {
  2008: 131187337,
  2012: 129068527,
  2016: 136498163,
  2020: 158433557,
  2024: 154863739,
};

// Statewide-only ballots, e.g. Maine overseas votes and Rhode Island's federal precinct.
// They must not be silently redistributed to counties.
const statewideOnly: Record<string, number[]> = {
  "2012/23": [2071, 858, 125],
  "2012/44": [268, 53, 12],
  "2016/23": [3017, 648, 321],
  "2016/44": [637, 53, 38],
};

function read(path: string) {
  try {
    return execFileSync("git", ["show", `${snapshot}:data/${path}`], { cwd: import.meta.dirname });
  } catch (cause) {
    throw new Error(`Could not read ${path} from ${snapshot}. Use a full clone for the historical build.`, { cause });
  }
}

function votes(path: string) {
  const table = tableFromIPC(read(path));
  if (table.names.join() !== "id,dem,rep,other,total") throw new Error(`Unexpected columns in ${path}`);
  return table.toArray() as Votes[];
}

export function checkTotals(year: number, expected: number, states: Votes[], counties: Votes[]) {
  const actual = states.reduce((sum, row) => sum + row.total, 0);
  if (actual !== expected) throw new Error(`${year}: national total ${actual} differs from ${expected}`);
  for (const state of states) {
    const detail = counties.filter(c => c.id.startsWith(state.id));
    if (year < 2024 && ["02", "09"].includes(state.id)) {
      if (detail.length) throw new Error(`${year}: incompatible reporting geography in ${state.id}`);
      continue;
    }
    const extra = statewideOnly[`${year}/${state.id}`] ?? [0, 0, 0];
    for (const [index, key] of (["dem", "rep", "other"] as const).entries()) {
      if (detail.reduce((sum, row) => sum + row[key], extra[index]) !== state[key]) {
        throw new Error(`${year}: county ${key} votes do not match state ${state.id}`);
      }
    }
  }
}

// Preserve suspect Senate counts only in the local audit input. Never pass
// unchecked rows to the map release writer.
export function* archiveVotes() {
  const manifest = JSON.parse(read("manifest.json").toString());
  for (const { office, year, source, levels } of manifest.results) {
    for (const level of ["state", "county"]) {
      for (const row of votes(levels[level].table)) yield { office, year, level, source, ...row };
    }
  }
}

export function historicalTables(): TableFragment[] {
  const manifest = JSON.parse(read("manifest.json").toString());
  const tables: TableFragment[] = [];
  for (const [year, expected] of Object.entries(totals)) {
    const result = manifest.results.find((r: { office: string; year: number }) =>
      r.office === "president" && r.year === Number(year));
    const state = votes(result.levels.state.table);
    const county = votes(result.levels.county.table);
    checkTotals(Number(year), expected, state, county);
    for (const level of ["state", "county"] as const) {
      tables.push(voteTable({
        id: `president-${year}-${level}`,
        revision: "1",
        geography: { level, vintage: level === "state" ? "us-2024" : "reporting-2024" },
        coverage: level === "county" && year !== "2024" ? "partial" : "complete",
        source: result.source,
        sourceVersion: `${snapshot}:data/${result.levels[level].table}`,
        license: "Unverified redistribution rights. Local use only.",
      }, level === "state" ? state : county));
    }
  }
  return tables;
}
