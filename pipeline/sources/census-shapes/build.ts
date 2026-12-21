// Build per-state county and district shapes from one shared topology, so both
// layers have the same shoreline and identical lines where they coincide.
//
//   node --experimental-strip-types sources/census-shapes/build.ts [NY,MD,FL,LA] [--interval 100]
//
// Writes dist/census-shapes/state/<fips>.topojson with objects `counties` and
// `cds` sharing arcs. Compare against the checked-in fixtures before replacing them.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { STATES } from "../boundaries/states.ts";
import { detail, edgeMismatch, idDiff, ids, type Topology } from "./index.ts";

const MAPSHAPER = "mapshaper@0.8.10";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const raw = here("../../raw/census-shapes/");
const out = here("../../dist/census-shapes/");
const fixtures = here("../../../apps/components/public/geo/shapes/");

const args = process.argv.slice(2);
const flag = args.indexOf("--interval");
const interval = flag >= 0 ? Number(args[flag + 1]) : 100;
const list = args.find((a, i) => !a.startsWith("--") && (flag < 0 || i !== flag + 1)) ?? "NY,MD,FL,LA";
const states = list.split(",").map(abbr => {
  const s = STATES.find(s => s.abbr === abbr.trim().toUpperCase());
  if (!s) throw new Error(`Unknown state ${abbr}`);
  return s;
});
if (!(interval > 0)) throw new Error("--interval must be a positive number of meters");

const pins: Record<string, [string, string]> = JSON.parse(readFileSync(here("./inputs.json"), "utf8"));
mkdirSync(raw, { recursive: true });
for (const [name, [url, sha]] of Object.entries(pins)) {
  const zip = raw + name;
  if (!existsSync(zip)) execFileSync("curl", ["-sSfL", "-o", zip, url], { stdio: "inherit" });
  const got = createHash("sha256").update(readFileSync(zip)).digest("hex");
  if (got !== sha) throw new Error(`${name}: expected sha256 ${sha}, got ${got}`);
  const dir = zip.replace(/\.zip$/, "");
  if (!existsSync(dir)) execFileSync("unzip", ["-oq", zip, "-d", dir]);
}
const shp = (name: string) => raw + name + "/" + name + ".shp";

mkdirSync(out + "state", { recursive: true });
const read = (path: string): Topology => JSON.parse(readFileSync(path, "utf8"));
const nationalCds = read(fixtures + "cd.topojson");
const km = (m: number) => (m / 1000).toFixed(2) + " km";
const kb = (path: string) => Math.round(statSync(path).size / 1024) + " KB";
const gz = (path: string) => Math.round(gzipSync(readFileSync(path)).length / 1024) + " KB";
let failed = false;

for (const { fips, abbr } of states) {
  const file = `${out}state/${fips}.topojson`;
  execFileSync("pnpm", ["dlx", MAPSHAPER, "-quiet",
    "-i", shp("cb_2024_us_county_500k"), shp("cb_2024_us_cd119_500k"), "combine-files",
    "-rename-layers", "counties,cds", "target=*",
    "-filter", `STATEFP == "${fips}"`, "target=*",
    // ZZ marks water-only parts that belong to no district.
    "-filter", `CD119FP != "ZZ"`, "target=cds",
    "-proj", "albersusa", "target=*",
    "-simplify", `interval=${interval}`, "keep-shapes",
    "-each", "id=GEOID, name=NAMELSAD, state=STATEFP", "target=*",
    "-filter-fields", "id,name,state", "target=*",
    // A ~7 m grid for a typical state, like the current detail files.
    "-o", file, "target=*", "format=topojson", "id-field=id", "quantization=100000",
  ], { stdio: ["ignore", "ignore", "inherit"] });

  const check = read(file);
  const edges = edgeMismatch(check, "counties", "cds");
  const counties = idDiff(ids(check, "counties"), ids(read(`${fixtures}state/${fips}.topojson`), "counties"));
  const cds = idDiff(ids(check, "cds"), ids(nationalCds, "cds").filter(id => id.startsWith(fips)));
  const problems = [
    edges.counties.length || edges.cds.length ? `outer edges differ (${edges.counties.length} county-only, ${edges.cds.length} district-only arcs)` : "",
    counties.missing.length || counties.extra.length ? `county ids differ: missing ${counties.missing}, extra ${counties.extra}` : "",
    cds.missing.length || cds.extra.length ? `district ids differ: missing ${cds.missing}, extra ${cds.extra}` : "",
  ].filter(Boolean);
  failed ||= problems.length > 0;

  const oldCounty = detail(read(`${fixtures}state/${fips}.topojson`), "counties");
  const oldCd = detail(nationalCds, "cds", g => String(g.id).startsWith(fips));
  const newCounty = detail(check, "counties");
  const newCd = detail(check, "cds");
  console.log(`${abbr} (${fips})${problems.length ? " FAILED: " + problems.join("; ") : ": edges and ids match"}`);
  console.log(`  counties  ${oldCounty.points} → ${newCounty.points} points, segment ${km(oldCounty.segment)} → ${km(newCounty.segment)}`);
  console.log(`  districts ${oldCd.points} → ${newCd.points} points, segment ${km(oldCd.segment)} → ${km(newCd.segment)}`);
  console.log(`  file      ${kb(file)}, ${gz(file)} gzipped`);
}
if (failed) process.exit(1);
