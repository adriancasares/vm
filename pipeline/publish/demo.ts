import { resolve } from "node:path";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { demoTable } from "../sources/demo/index.ts";
import { countyTables } from "../sources/medsl/index.ts";
import { writeRelease } from "./release.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const dir = resolve(import.meta.dirname, "../dist/demo");
const manifest = await writeRelease(dir, boundaries, [demoTable(), ...countyTables()]);
console.log(`Public demo ${manifest.release} in ${dir}`);
