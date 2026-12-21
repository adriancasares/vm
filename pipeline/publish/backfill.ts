import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { backfill, cache } from "../sources/backfill/index.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { writeRelease } from "./release.ts";

if (!existsSync(cache)) throw Error("Run pnpm --filter @models/pipeline fetch:backfill first");
const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const { tables, comparisons, coverage, unassigned } = backfill(JSON.parse(readFileSync(cache, "utf8")), boundaries.county.rows);
const dir = resolve(import.meta.dirname, "../dist/general-2016-2025");
const manifest = await writeRelease(dir, boundaries, tables);
writeFileSync(join(dir, "coverage.json"), JSON.stringify({ release: manifest.release, comparisons, coverage, unassigned }, null, 2) + "\n");
console.log(`Local inventory: ${coverage.length} contests, ${tables.length} mapped tables. See ${dir}/coverage.json`);
