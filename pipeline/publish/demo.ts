import { resolve } from "node:path";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { demoTable } from "../sources/demo/index.ts";
import { writeRelease } from "./release.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
const dir = resolve(import.meta.dirname, "../dist/demo");
const manifest = await writeRelease(dir, boundaries, [demoTable()]);
console.log(`Synthetic demo ${manifest.release} in ${dir}`);
