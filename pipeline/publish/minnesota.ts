import { writeFileSync } from "node:fs";
import { csvRow } from "./csv.ts";
import { resolve } from "node:path";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { cache, readInputs } from "../sources/minnesota/files.ts";
import { minnesotaTables } from "../sources/minnesota/index.ts";
import { writeRelease } from "./release.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const elections = await readInputs(cache, process.argv.includes("--offline"));
const tables = [...elections].flatMap(([date, files]) => minnesotaTables(date, files, boundaries.county.rows));
const dir = resolve(import.meta.dirname, "../dist/minnesota");
const manifest = await writeRelease(dir, boundaries, tables);
console.log(`Minnesota ${manifest.release}, ${manifest.tables.length} contests in ${dir}. Local use only.`);

const lines = ["contest,id,dem,rep,other,total,source,checksum"];
for (const { metadata, rows } of tables) {
  for await (const { id, dem, rep, other, total } of rows) {
    lines.push(csvRow([metadata.id.replace(/-county$/, ""), id, dem, rep, other, total, metadata.source, metadata.sourceVersion]));
  }
}
writeFileSync(resolve(dir, "minnesota.csv"), lines.join("\n") + "\n");
