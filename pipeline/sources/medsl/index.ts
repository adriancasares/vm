import { readFileSync } from "node:fs";
import { voteTable, type Votes } from "../votes.ts";

const years = ["2016", "2020", "2024"];

function reportingId(year: string, unit: string) {
  // The shapes use CT planning regions and post-redistricting AK house districts.
  if (unit.startsWith("09") || unit === "CT-STATEWIDE-WRITEIN") return;
  if (unit.startsWith("AK-DISTRICT-")) {
    if (year !== "2024" || unit === "AK-DISTRICT-99") return;
    return unit.replace("AK-DISTRICT-", "02-HD");
  }
  if (unit === "51515" || unit === "ME-MAINE-UOCAVA" || unit === "RI-FEDERAL-PRECINCT") return;
  return unit === "MO-KANSAS-CITY" ? "29095" : unit;
}

export function medslCounts() {
  const input = readFileSync(new URL("./counts.csv", import.meta.url), "utf8");
  return input.trim().split(/\r?\n/).slice(1).map(line => {
    const [year, unit_id, dem, rep, total] = line.split(",");
    return { year, unit_id, dem, rep, total };
  });
}

export function countyTables() {
  const elections = new Map(years.map(year => [year, new Map<string, Votes>()]));
  const seen = new Set<string>();
  for (const { year, unit_id: unit, dem: d, rep: r, total: t } of medslCounts()) {
    const counties = elections.get(year);
    const key = year + "/" + unit;
    if (!counties || seen.has(key) || !d || !r || !t) throw Error("Invalid MEDSL row " + key);
    seen.add(key);
    const id = reportingId(year, unit);
    if (!id) continue;
    // Combine the Kansas City election authority with Jackson County before dividing.
    const row = counties.get(id) ?? { id, dem: 0, rep: 0, total: 0, other: 0 };
    row.dem += Number(d);
    row.rep += Number(r);
    row.total += Number(t);
    row.other = row.total - row.dem - row.rep;
    counties.set(id, row);
  }

  return Array.from(elections, ([year, counties]) => voteTable({
    id: `president-${year}-county`, revision: "medsl-v20",
    geography: { level: "county", vintage: "reporting-2024" }, coverage: "partial",
    source: "MIT Election Data and Science Lab, County Presidential Election Returns 2000–2024, https://doi.org/10.7910/DVN/VOQCHQ",
    sourceVersion: "Harvard Dataverse V20 via electiondata.dev 2026-10-26.a942e8daa5",
    license: "CC0-1.0",
  }, [...counties.values()]));
}
