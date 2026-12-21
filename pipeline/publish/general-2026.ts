import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { audit, readSnapshot } from "../sources/callthemap/index.ts";
import { writeRelease } from "./release.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const { tables, coverage } = audit(readSnapshot(), boundaries.county.rows);
const dir = resolve(import.meta.dirname, "../dist/general-2026");
const manifest = await writeRelease(dir, boundaries, tables);
writeFileSync(join(dir, "coverage.json"), JSON.stringify({ release: manifest.release, coverage }, null, 2) + "\n");
const uncontested = coverage.filter(r => r.unopposed).length;
const held = coverage.filter(r => r.held).length;
console.log(`2026 local snapshot: ${tables.length} reconciled tables, ${uncontested} unopposed without counts, ${held} held. See ${dir}/coverage.json`);
