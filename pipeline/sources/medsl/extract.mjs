// Run manually with the pinned Election Data CSV. Builds use the checked-in extract.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const input = readFileSync(process.argv[2]);
if (createHash("sha256").update(input).digest("hex") !== "57185c4be209d8832a46a3bbcc13187669bfd0452da8c4502ab3be5cac6a293d") {
  throw Error("Expected the MEDSL V20 mirror from 2026-10-26.a942e8daa5");
}

const counts = new Map();
for (const line of input.toString().split("\n")) {
  if (!/^(2016|2020|2024),/.test(line)) continue;
  // No quoted fields in these years of the pinned CSV.
  const fields = line.split(",");
  if (line.includes('"') || fields.length !== 15) throw Error("Unexpected CSV format");
  const [year, , , , , , , unit, , , party, votes, total] = fields;
  const key = year + "," + unit;
  const row = counts.get(key) ?? { total };
  if (total !== row.total) throw Error("Inconsistent total for " + key);
  if (party === "DEMOCRAT" || party === "REPUBLICAN") {
    if (row[party] || !votes) throw Error("Invalid major-party count for " + key);
    row[party] = votes;
  }
  counts.set(key, row);
}

const lines = ["year,unit_id,dem,rep,total"];
for (const [key, { DEMOCRAT, REPUBLICAN, total }] of counts) {
  if (!DEMOCRAT || !REPUBLICAN || !total) throw Error("Incomplete returns for " + key);
  lines.push([key, DEMOCRAT, REPUBLICAN, total].join(","));
}
writeFileSync(new URL("counts.csv", import.meta.url), lines.join("\n") + "\n");
