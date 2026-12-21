import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { STATES } from "../boundaries/states.ts";
import type { Row, TableFragment } from "../contract.ts";
import { voteTable, type Votes } from "../votes.ts";

export interface Race {
  id: string;
  state: string;
  office: "House" | "Senate" | "Governor";
  status: "final" | "called" | "counting";
  url: string;
  total: number | null;
  candidates: [party: string, votes: number | null][];
  counties: [fips: string, partyA: string, votesA: number, partyB: string, votesB: number,
    other: number, total: number, finished: string][];
}

export function readSnapshot(): Race[] {
  return readFileSync(new URL("2026.jsonl", import.meta.url), "utf8").trim().split("\n").map(line => JSON.parse(line));
}

function count(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error("Invalid 2026 vote count: " + n);
  return n;
}

function bucket(party: string) {
  if (!["D", "R", "I", "L", "G", "O", ""].includes(party)) throw Error("Unknown party " + party);
  return party === "D" ? "dem" : party === "R" ? "rep" : "other";
}

export function reconcile(race: Race, expected: Set<string>) {
  const rows: Votes[] = [];
  const seen = new Set<string>();
  const sums = { dem: 0, rep: 0, other: 0 };
  for (const [id, a, av, b, bv, other, total] of race.counties) {
    if (seen.has(id)) throw Error(`${race.id}: duplicate county ${id}`);
    seen.add(id);
    const row = { id, dem: 0, rep: 0, other: count(other), total: count(total) };
    row[bucket(a)] += count(av);
    row[bucket(b)] += count(bv);
    if (row.dem + row.rep + row.other !== total) throw Error(`${race.id}: invalid total for ${id}`);
    for (const key of ["dem", "rep", "other"] as const) sums[key] += row[key];
    rows.push(row);
  }
  if (race.total === null || race.candidates.some(([, n]) => n === null)) return "No reported vote total";
  if (!rows.length || [...seen].some(id => !expected.has(id)) ||
      (race.office !== "House" && seen.size !== expected.size)) return "Reporting geography";
  if (sums.dem + sums.rep + sums.other !== count(race.total)) return "County total differs";
  // County rows expose only two candidates individually. Any additional D/R
  // votes buried in the remainder must be recovered from a different source.
  for (const [party, n] of race.candidates) sums[bucket(party)] -= count(n!);
  if (Object.values(sums).some(n => n !== 0)) return "Party totals differ";
  return rows;
}

function expectedRaces() {
  const ids = new Set<string>();
  for (const { abbr, ev } of STATES) {
    if (abbr === "DC") continue;
    const seats = ev[2020] - 2;
    for (let n = 1; n <= seats; n++) ids.add(abbr + "-" + (seats === 1 ? "AL" : String(n).padStart(2, "0")));
  }
  const senate = "AK AL AR CO DE FL GA IA ID IL KS KY LA MA ME MI MN MS MT NC NE NH NJ NM OH OK OR RI SC SD TN TX VA WV WY";
  const governor = "AK AL AR AZ CA CO CT FL GA HI IA ID IL KS MA MD ME MI MN NE NH NM NV NY OH OK OR PA RI SC SD TN TX VT WI WY";
  for (const state of senate.split(" ")) ids.add("SEN-" + state);
  for (const state of governor.split(" ")) ids.add("GOV-" + state);
  return ids;
}

export function audit(races: Race[], geography: Row[]) {
  const pending = expectedRaces();
  const tables: TableFragment[] = [];
  const unitsByState = new Map(STATES.map(({ abbr, fips }) =>
    [abbr, new Set(geography.filter(g => g.parent === fips).map(g => g.id))]));
  const coverage = races.map(race => {
    const { id, state, office, status } = race;
    const units = unitsByState.get(state);
    const prefix = office === "House" ? state + "-" : office === "Senate" ? "SEN-" + state : "GOV-" + state;
    if (!units || !id.startsWith(prefix) || !pending.delete(id)) throw Error("Unexpected or duplicate race " + id);
    const result = reconcile(race, units);
    const unfinished = race.counties.filter(row => row[7] === "no").length;
    const record = { id, state, office, status, unfinished, rows: race.counties.length };
    if (typeof result === "string") return { ...record, table: null, held: result };
    const district = office === "House" ? "-" + id.slice(3).toLowerCase() : "";
    const special = id === "SEN-OH" || id === "SEN-FL" ? "-special" : "";
    const table = `${office.toLowerCase()}-2026-${state.toLowerCase()}${district}${special}-county`;
    tables.push(voteTable({
      id: table, revision: "1", coverage: "partial", geography: { level: "county", vintage: "reporting-2024" },
      source: `Call the Map (https://www.callthemap.com/results/data), in part from civicAPI (https://civicapi.org). ${id}, ${status}, ${unfinished} units marked unfinished. Aggregated by party. ${race.url}`,
      sourceVersion: "sha256:" + createHash("sha256").update(JSON.stringify(race)).digest("hex"),
      license: "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
    }, result));
    return { ...record, table, held: null };
  });
  if (pending.size) throw Error("Missing races: " + [...pending].join(", "));
  return { tables, coverage };
}
