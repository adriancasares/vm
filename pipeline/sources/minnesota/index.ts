import { createHash } from "node:crypto";
import type { Row } from "../contract.ts";
import { voteTable, type Votes } from "../votes.ts";
import { base } from "./files.ts";

function lines(bytes: Buffer) {
  // The 2024 county file has a UTF-8 BOM. Older exports use single-byte text.
  const encoding = bytes.subarray(0, 3).equals(Buffer.from("\uFEFF")) ? "utf-8" : "windows-1252";
  return new TextDecoder(encoding).decode(bytes).trimEnd().split(/\r?\n/).map(line => line.split(";"));
}

// Minnesota's two-digit county numbers are not FIPS. Match names within the state.
function countyIds(text: Buffer, geography: Row[]) {
  const names = new Map(geography.filter(row => row.parent === "27")
    .map(row => [String(row.name).replace(/ County$/, "").toLowerCase(), row.id]));
  const ids = new Map<string, string>();
  for (const [code, name] of lines(text)) {
    const id = names.get(name?.toLowerCase());
    if (!id || ids.has(code) || !/^\d{2}$/.test(code)) throw Error("Invalid Minnesota county " + code);
    ids.set(code, id);
    names.delete(name.toLowerCase());
  }
  if (names.size) throw Error("Missing Minnesota county: " + [...names.keys()][0]);
  return ids;
}

function family(label: string, district: string, year: string) {
  if (district && /^[1-8]$/.test(district) && label === "U.S. Representative District " + district) {
    return `house-${year}-mn-0${district}`;
  }
  if (!district) {
    if (label === "U.S. President & Vice President") return `president-${year}-mn`;
    if (label === "Governor & Lt Governor") return `governor-${year}-mn`;
    if (label === "U.S. Senator") return `senate-${year}-mn`;
    if (label === "U.S. Senator Special Election") return `senate-${year}-mn-special`;
  }
  throw Error("Unknown Minnesota contest: " + label);
}

function count(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error("Invalid count: " + value);
  return Number(value);
}

interface Tally extends Votes {
  candidates: Map<string, number>;
}

// One row per candidate, with the contest total repeated on each row.
function tally(rows: string[][], id: string): Tally {
  const total = count(rows[0][15]);
  const candidates = new Map<string, number>();
  const votes = { id, dem: 0, rep: 0, other: 0, total, candidates };
  for (const row of rows) {
    const [state, , precinct, , , , order, name, , , party, reporting, expected, value] = row;
    if (row.length !== 16 || state !== "MN" || precinct || !order || !name || !party ||
        count(reporting) !== count(expected) || count(row[15]) !== total) {
      throw Error("Inconsistent Minnesota return for " + id);
    }
    const key = [order, name, party].join(";");
    if (candidates.has(key)) throw Error("Duplicate candidate " + key);
    const n = count(value);
    candidates.set(key, n);
    votes[party === "DFL" ? "dem" : party === "R" ? "rep" : "other"] += n;
  }
  if (votes.dem + votes.rep + votes.other !== total) throw Error("Wrong contest total for " + id);
  return votes;
}

function group(rows: string[][], column: number) {
  const groups = new Map<string, string[][]>();
  for (const row of rows) {
    const key = row[column];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return groups;
}

export function minnesotaTables(date: string, files: Map<string, Buffer>, geography: Row[]) {
  const year = date.slice(0, 4);
  for (const name of ["Cntytbl.txt", "allracesbycounty.txt"]) {
    if (!files.has(name)) throw Error("Missing Minnesota file " + name);
  }
  const ids = countyIds(files.get("Cntytbl.txt")!, geography);
  const countyFile = files.get("allracesbycounty.txt")!;
  const counties = group(lines(countyFile), 3);
  const summaries = [...files].filter(([name]) => name !== "Cntytbl.txt" && name !== "allracesbycounty.txt");
  const contests = group(summaries.flatMap(([, text]) => lines(text)), 3);
  for (const [code, rows] of counties) {
    if (/^(U\.S\. |Governor & )/.test(rows[0][4]) && !contests.has(code)) {
      throw Error("Missing Minnesota contest totals for " + rows[0][4]);
    }
  }
  const checksum = createHash("sha256").update(countyFile).digest("hex");
  const source = base + date + "/allracesbycounty.txt";
  const status = year === "2026" ? "unofficial" : "certification unverified";

  return [...contests].map(([code, summary]) => {
    const [, , , , label, district] = summary[0];
    const id = family(label, district, year) + "-county";
    const detail = counties.get(code) ?? [];
    if (summary.some(row => row[1]) || [...summary, ...detail].some(row => row[4] !== label || row[5] !== district)) {
      throw Error("Inconsistent contest " + id);
    }
    const expected = tally(summary, id);
    const sums = new Map<string, number>();
    const rows: Votes[] = [];
    for (const [county, entries] of group(detail, 1)) {
      const fips = ids.get(county);
      if (!fips) throw Error("Unknown Minnesota county " + county);
      const result = tally(entries, fips);
      if (result.candidates.size !== expected.candidates.size) throw Error("Incomplete candidate list for " + fips);
      for (const [key, votes] of result.candidates) {
        if (!expected.candidates.has(key)) throw Error("Unknown candidate " + key);
        sums.set(key, (sums.get(key) ?? 0) + votes);
      }
      rows.push(result);
    }
    if (!district && rows.length !== ids.size) throw Error("Incomplete county coverage for " + id);
    for (const [key, n] of expected.candidates) {
      if (sums.get(key) !== n) throw Error(`${id}: county sum differs for ${key}`);
    }
    // District membership comes from the election file, never from a current CD overlay.
    return voteTable({
      id, revision: "1", coverage: "partial", geography: { level: "county", vintage: "reporting-2024" },
      source: `Minnesota Secretary of State, ${label}, ${date} (${status}), ${source}`,
      sourceVersion: "sha256:" + checksum,
      license: "Redistribution unverified. Local use only.",
    }, rows);
  });
}
