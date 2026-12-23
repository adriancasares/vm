import { writeFileSync } from "node:fs";
import { csvRow } from "./csv.ts";
import { resolve } from "node:path";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { archiveVotes, historicalTables } from "../sources/snapshot/index.ts";
import { writeRelease } from "./release.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const dir = resolve(import.meta.dirname, "../dist");
const manifest = await writeRelease(dir, boundaries, historicalTables());
console.log(`Historical release ${manifest.release}, ${manifest.tables.length} tables in ${dir}. Local use only.`);

const lines = ["office,year,level,id,dem,rep,other,total,source"];
for (const { office, year, level, id, dem, rep, other, total, source } of archiveVotes()) {
  lines.push(csvRow([office, year, level, id, dem, rep, other, total, source]));
}
writeFileSync(resolve(dir, "archive.csv"), lines.join("\n") + "\n");
