import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { backfill, cache } from "../sources/backfill/index.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { STATES } from "../sources/boundaries/states.ts";
import { audit, readSnapshot } from "../sources/callthemap/index.ts";
import type { TableFragment } from "../sources/contract.ts";
import type { Votes } from "../sources/votes.ts";
import { validatedRows } from "../validate/table.ts";

const ct = ["Fairfield", "Hartford", "Litchfield", "Middlesex", "New Haven", "New London", "Tolland", "Windham"];
const columns = ["contest", "office", "year", "state", "seat", "unit", "name", "kind",
  "dem", "rep", "other", "total", "status", "difference", "winner"];
const states = new Map(STATES.map(s => [s.fips, s.abbr]));

export function csvRow(values: (string | number | null)[]) {
  return values.map(value => {
    const s = String(value ?? "");
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  }).join(",");
}

// Only historic reporting units with matching boundaries can be paired.
// Normalize both presidential and down-ballot forms of the old Alaska IDs.
export function historicalUnit(raw: string) {
  if (/^090\d\d$/.test(raw)) return [raw, ct[(Number(raw.slice(2)) - 1) / 2] + " County"];
  const district = /^(?:AK-DISTRICT-|HD)(\d+)$/.exec(raw)?.[1];
  if (!district) throw Error("Unknown historical unit " + raw);
  return ["02-old-HD" + district.padStart(2, "0"), "House district " + Number(district)];
}

type Entry = {
  id: string;
  table: string | null;
  historical?: Votes[];
  separate: (Omit<Votes, "id"> & { id?: string; unit?: string })[];
  status: string;
  difference?: number | null;
  winner?: string | null;
  unopposedUnits?: string[];
};

export async function electionFile() {
  if (!existsSync(cache)) throw Error("Run pnpm --filter @models/pipeline fetch:backfill first");
  const { county } = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
  const names = new Map(county.rows.map(r => [r.id, String(r.name)]));
  const before = backfill(JSON.parse(readFileSync(cache, "utf8")), county.rows);
  const snapshot = readSnapshot();
  const latest = audit(snapshot, county.rows);
  const lines = [csvRow(columns)];
  const provenance: Record<string, unknown> = {};
  const tables = new Map<string, TableFragment>();
  for (const table of [...before.tables, ...latest.tables]) tables.set(table.metadata.id, table);

  async function append(entry: Entry, source: unknown) {
    const { id, table, status, winner } = entry;
    const [office, year, postal, seat = ""] = id.split("-");
    if (Object.hasOwn(provenance, id)) throw Error("Duplicate contest " + id);
    provenance[id] = source;
    function emit(unit: string, name: string, kind: string, votes?: Votes) {
      const state = postal?.toUpperCase() ?? states.get(unit.slice(0, 2)) ?? unit.slice(0, 2);
      lines.push(csvRow([id, office, year, state, seat, unit, name, kind,
        votes?.dem ?? null, votes?.rep ?? null, votes?.other ?? null, votes?.total ?? null,
        status, entry.difference ?? null, winner ?? null]));
    }
    if (table) {
      const fragment = tables.get(table);
      if (!fragment || table !== id + "-county") throw Error("Missing table " + id);
      for (const row of await validatedRows(fragment, county)) {
        const { id: unit, dem, rep, other, total } = row;
        emit(unit, names.get(unit)!, "mapped", { id: unit, dem: Number(dem), rep: Number(rep), other: Number(other), total: Number(total) });
      }
    } else if (!winner && !entry.historical?.length) throw Error("No returns for " + id);
    for (const row of entry.historical ?? []) {
      const [unit, name] = historicalUnit(row.id);
      emit(unit, name, "historical", row);
    }
    for (const row of entry.separate) {
      const unit = row.id ?? row.unit!;
      emit(unit, unit, "separate", { ...row, id: unit });
    }
    for (const unit of entry.unopposedUnits ?? []) emit(unit, names.get(unit)!, "unopposed");
  }

  for (const row of before.coverage) {
    const status = "winner" in row && row.winner ? "unopposed"
      : "difference" in row && row.difference !== null ? row.difference ? "differs" : "matches" : "unchecked";
    await append({ ...row, status }, "sources" in row ? row.sources : row.source);
  }
  for (const row of latest.coverage) {
    if (row.held) throw Error("Held race " + row.id);
    const id = row.table?.replace(/-county$/, "") ?? "house-2026-" + row.id.toLowerCase();
    await append({
      ...row, id, status: row.unopposed ? "unopposed" : row.unfinished ? "unfinished" : row.status,
      winner: row.unopposed?.candidate,
      unopposedUnits: row.unopposed ? snapshot.find(r => r.id === row.id)!.counties.map(c => c[0]) : undefined,
    }, [...row.sources, ...(row.unopposed ? [row.unopposed.source] : [])]);
  }
  // Preserve votes lacking a valid seat without attaching them to a contest.
  for (const row of before.unassigned) {
    lines.push(csvRow(["", "house", row.year, row.state_po, "", row.county_fips, row.county_name,
      "unassigned", null, null, null, row.votes, "unassigned", null, null]));
  }
  return { csv: lines.join("\n") + "\n", provenance, comparisons: before.comparisons };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { csv, provenance, comparisons } = await electionFile();
  const dir = resolve(import.meta.dirname, "../dist/elections");
  mkdirSync(dir, { recursive: true });
  const file = "general-elections-2016-2026.csv";
  const sha256 = createHash("sha256").update(csv).digest("hex");
  writeFileSync(join(dir, file), csv);
  writeFileSync(join(dir, "sources.json"), JSON.stringify({ file, sha256, comparisons, provenance }, null, 2) + "\n");
  console.log(`${Object.keys(provenance).length} contests in ${dir}/${file}. Provisional, local use only.`);
}
