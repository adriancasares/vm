// Build only the public notebook tables. Never walk dist/ or a local cache.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { STATES } from "../sources/boundaries/states.ts";
import { demoTable, margins } from "../sources/demo/index.ts";
import { cycles, districtPlan } from "../sources/election-districts/index.ts";
import { countyTables, medslCounts } from "../sources/medsl/index.ts";
import { validatedRows } from "../validate/table.ts";
import { arrow } from "./release.ts";

export async function publicTables() {
  const { state, county, cd } = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
  const states = new Map(STATES.map(s => [s.fips, s.abbr]));
  const tables: Record<string, Uint8Array> = {
    states: arrow(state.rows),
    counties: arrow(county.rows),
    districts: arrow(cd.rows),
    plans: arrow(cycles.flatMap(year =>
      Object.entries(districtPlan(year)).map(([id, plan]) => ({ year, id, plan })))),
    margins: arrow(state.rows.map(({ id }) => ({ id, points: margins[states.get(id)!] }))),
    counts: arrow(medslCounts()),
  };
  const demo = demoTable();
  tables.votes = arrow(await validatedRows(demo, state), demo.metadata.columns);
  for (const table of countyTables()) {
    const year = table.metadata.id.split("-")[1];
    tables["returns.y" + year] = arrow(await validatedRows(table, county), table.metadata.columns);
  }
  return tables;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tables = await publicTables();
  const result = Object.entries(tables).map(([name, data]) => [name, {
    hash: createHash("sha256").update(data).digest("hex"),
    bytes: gzipSync(data).toString("base64"),
  }]);
  process.stdout.write(JSON.stringify(Object.fromEntries(result)));
}
