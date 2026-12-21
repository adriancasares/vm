import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { STATES } from "../boundaries/states.ts";
import type { Row, TableFragment } from "../contract.ts";
import { countyTables } from "../medsl/index.ts";
import { voteTable, type Votes } from "../votes.ts";

type Race = {
  units: Record<string, [number, number, number]>;
  sources: [string, string][];
  winner: string | null;
  unopposedUnits?: string[];
};
type Input = { references: Record<string, number>; races: Record<string, Race>; unassigned: { year: string; state_po: string; county_fips: string; county_name: string; votes: string }[] };
export const cache = new URL("../../raw/backfill/counts.json", import.meta.url);
const pins: Record<string, [string, string]> = JSON.parse(readFileSync(new URL("./inputs.json", import.meta.url), "utf8"));

const senate = [
  "AK AL AR AZ CA CO CT FL GA HI IA ID IL IN KS KY LA MD MO NC ND NH NV NY OH OK OR PA SC SD UT VT WA WI",
  "AZ CA CT DE FL HI IN MA MD ME MI MN MO MS MT ND NE NJ NM NV NY OH PA RI TN TX UT VA VT WA WI WV WY",
  "AK AL AR CO DE GA IA ID IL KS KY LA MA ME MI MN MS MT NC NE NH NJ NM OK OR RI SC SD TN TX VA WV WY",
];
const governors = "DE IN MO MT NC ND NH UT VT WA WV";
const midterms = "AK AL AR AZ CA CO CT FL GA HI IA ID IL KS MA MD ME MI MN NE NH NM NV NY OH OK OR PA RI SC SD TN TX VT WI WY";

export function roster() {
  const keys = new Set<string>();
  function add(office: string, year: number, states: string, suffix = "") {
    for (const state of states.split(" ")) keys.add(`${office}-${year}-${state}${suffix}`);
  }
  for (let year = 2016; year <= 2024; year += 2) {
    for (const { abbr, ev } of STATES) {
      if (abbr === "DC") continue;
      const seats = ev[year < 2022 ? 2010 : 2020] - 2;
      for (let i = 1; i <= seats; i++) add("house", year, abbr, seats === 1 ? "-al" : "-" + String(i).padStart(2, "0"));
    }
    add("senate", year, senate[((year - 2016) / 2) % 3]);
    add("governor", year, year % 4 ? midterms : governors);
    add("governor", year + 1, year % 4 ? "KY LA MS" : "NJ VA");
  }
  add("governor", 2016, "OR");
  add("senate", 2017, "AL", "-special");
  add("senate", 2018, "MN MS", "-special");
  add("senate", 2020, "AZ GA", "-special");
  add("senate", 2022, "CA OK", "-special");
  add("senate", 2024, "CA NE", "-special");
  return keys;
}

// Alaska used a different state House plan before 2022. Connecticut's eight
// counties do not correspond one-to-one to the nine modern planning regions.
export function reportingUnits(state: string, year: number, geography: Row[]) {
  if (state === "CT") return new Set(["09001", "09003", "09005", "09007", "09009", "09011", "09013", "09015"]);
  if (state === "AK" && year < 2022) return new Set(Array.from({ length: 40 }, (_, i) => "HD" + String(i + 1).padStart(2, "0")));
  const fips = STATES.find(s => s.abbr === state)!.fips;
  return new Set(geography.filter(row => row.parent === fips).map(row => row.id));
}

export function backfill(input: Input, geography: Row[]) {
  const pending = roster();
  const mapped = new Set(geography.map(row => row.id));
  const tables: TableFragment[] = [];
  const house = new Map<string, Set<string>>();
  const coverage = Object.entries(input.races).map(([key, race]) => {
    if (!pending.delete(key)) throw Error("Unexpected race " + key);
    const [office, date, state] = key.split("-");
    const year = Number(date);
    const expected = reportingUnits(state, year, geography);
    const rows: Votes[] = [], historical: Votes[] = [], separate: Votes[] = [];
    const { winner, units, unopposedUnits } = race;
    const hasCounts = Object.keys(units).length > 0;
    if (winner ? office !== "house" || !unopposedUnits?.length || hasCounts : !hasCounts) {
      throw Error("Missing or conflicting counts for " + key);
    }
    for (const [id, counts] of Object.entries(units)) {
      if (counts.length !== 3 || counts.some(n => !Number.isSafeInteger(n) || n < 0)) throw Error("Invalid votes for " + key);
      const [dem, rep, other] = counts;
      const row = { id, dem, rep, other, total: dem + rep + other };
      if ((state === "AK" && id === "HD99") || (key === "governor-2022-GA" && id === "STATE FLOATING")) {
        separate.push(row);
      } else if (mapped.has(id)) rows.push(row);
      else historical.push(row);
    }
    if (!winner && !rows.length && !historical.length) throw Error("No county returns for " + key);
    const group = date + "-" + state;
    const missing = office === "house" ? house.get(group) ?? new Set(expected) : new Set(expected);
    for (const id of winner ? unopposedUnits! : [...rows, ...historical].map(row => row.id)) {
      if (!expected.has(id)) throw Error(`${key}: invalid unit ${id}`);
      missing.delete(id);
    }
    if (office === "house") house.set(group, missing);
    else if (missing.size) throw Error(`${key}: missing ${[...missing]}`);
    const id = key.toLowerCase();
    const table = rows.length ? id + "-county" : null;
    const sources = race.sources.map(([file, detail]) => ({ file, detail, url: pins[file][0], sha256: pins[file][1] }));
    const urls = [...new Set(sources.map(s => s.url))];
    const reference = input.references[key] ?? null;
    const counted = [...rows, ...historical, ...separate].reduce((sum, r) => sum + r.total, 0);
    const difference = reference === null || winner ? null : counted - reference;
    // Delaware and New Hampshire replaced the initial county extract.
    const revision = sources.some(s => s.file === "de.csv" || s.file === "nh.csv") ? "2" : "1";
    if (table) tables.push(voteTable({
      id: table, revision, coverage: "partial", geography: { level: "county", vintage: "reporting-2024" },
      source: `${key}, provisional party sums. ${urls.join(", ")}. See coverage.json for separate returns and source details.`,
      sourceVersion: "sha256:" + createHash("sha256").update(JSON.stringify({ sources, units })).digest("hex"),
      license: "Local use only. See pipeline/README.md for credits and source restrictions.",
    }, rows));
    return { id, table, rows: rows.length, historical, separate, reference, difference, winner, unopposedUnits, sources };
  });
  if (pending.size) throw Error("Missing races: " + [...pending].join(", "));
  for (const [group, missing] of house) {
    if (missing.size) throw Error(`House ${group}: no district accounts for ${[...missing]}`);
  }

  // Keep the existing presidential tables identical to the public build.
  const presidential = countyTables();
  const lines = readFileSync(new URL("../medsl/counts.csv", import.meta.url), "utf8").trim().split(/\r?\n/).slice(1);
  const president = presidential.map(({ metadata, rows }) => {
    const year = metadata.id.split("-")[1];
    const historical: Votes[] = [], separate: Votes[] = [];
    for (const line of lines) {
      const [date, id, d, r, t] = line.split(",");
      if (year !== date || mapped.has(id) || id === "MO-KANSAS-CITY" || id === "51515") continue;
      const row = { id, dem: +d, rep: +r, other: +t - +d - +r, total: +t };
      if (id.startsWith("09")) historical.push(row);
      else if (id.startsWith("AK-DISTRICT-") && id !== "AK-DISTRICT-99") {
        if (year !== "2024") historical.push(row);
      } else separate.push(row);
    }
    const expected = new Set(STATES.flatMap(s => [...reportingUnits(s.abbr, Number(year), geography)]));
    if (!Array.isArray(rows)) throw Error("Presidential rows must be materialized");
    for (const { id } of [...rows, ...historical]) {
      const unit = id.replace(/^AK-DISTRICT-(\d+)$/, (_: string, n: string) => "HD" + n.padStart(2, "0"));
      if (!expected.delete(unit)) throw Error(`Unexpected presidential unit ${year} ${id}`);
    }
    if (expected.size) throw Error(`Missing presidential units ${year}: ${[...expected]}`);
    return { id: "president-" + year, table: metadata.id, rows: rows.length, historical, separate, source: metadata.source };
  });
  const comparisons = { house: pins["house-ref.csv"], senate: pins["senate-ref.csv"] };
  return { comparisons, tables: [...tables, ...presidential], coverage: [...coverage, ...president], unassigned: input.unassigned };
}
