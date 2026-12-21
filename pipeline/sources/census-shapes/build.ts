// Build every boundary shape file from one projected topology, so counties,
// districts and states share a shoreline at every zoom and in every file.
//
//   node --experimental-strip-types sources/census-shapes/build.ts [NY,MD,...] [--interval 100] [--national 1500] [--install]
//
// Writes dist/census-shapes/{national.topojson,cd.topojson,state/<fips>.topojson}.
// With every state built and all checks passing, --install copies them over
// the checked-in shapes in apps/components/public/geo/shapes.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { STATES } from "../boundaries/states.ts";
import { adopt, detail, edgeMismatch, type Topology } from "./index.ts";

const MAPSHAPER = "mapshaper@0.8.10";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const raw = here("../../raw/census-shapes/");
const out = here("../../dist/census-shapes/");
const fixtures = here("../../../apps/components/public/geo/shapes/");

// Alaska's reporting units are its 40 state House districts, which the Census
// county file does not have. Keep the current Alaska shapes and draw its
// at-large district as the whole state.
const ALASKA = "02";

const args = process.argv.slice(2);
const options = new Set(["--interval", "--national"]);
function option(name: string, fallback: number) {
  const i = args.indexOf(name);
  const value = i >= 0 ? Number(args[i + 1]) : fallback;
  if (!(value > 0)) throw new Error(`${name} must be a positive number of meters`);
  return value;
}
const interval = option("--interval", 100);
const national = option("--national", 1500);
const install = args.includes("--install");
const list = args.find((a, i) => !a.startsWith("--") && !options.has(args[i - 1]));
const states = list ? list.split(",").map(abbr => {
  const s = STATES.find(s => s.abbr === abbr.trim().toUpperCase());
  if (!s) throw new Error(`Unknown state ${abbr}`);
  return s;
}) : STATES;
if (install && states.length !== STATES.length) throw new Error("--install needs every state");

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
const mapshaper = (...commands: string[]) =>
  execFileSync("pnpm", ["dlx", MAPSHAPER, "-quiet", ...commands], { stdio: ["ignore", "ignore", "inherit"] });
const read = (path: string): Topology => JSON.parse(readFileSync(path, "utf8"));
const write = (path: string, topology: Topology) => writeFileSync(path, JSON.stringify(topology));
const reference = { national: read(fixtures + "national.topojson"), cd: read(fixtures + "cd.topojson") };
mkdirSync(out + "state", { recursive: true });
let failed = false;
function check(label: string, topology: Topology) {
  const edges = edgeMismatch(topology, "counties", "cds");
  if (!edges.counties.length && !edges.cds.length) return true;
  console.log(`${label} FAILED: outer edges differ (${edges.counties.length} county-only, ${edges.cds.length} district-only arcs)`);
  failed = true;
  return false;
}
/** A reference topology holding only one state's features, for adopt. */
function only(topology: Topology, object: string, fips: string): Topology {
  const geometries = topology.objects[object].geometries.filter(g => String(g.id).startsWith(fips));
  return { ...topology, objects: { [object]: { type: "GeometryCollection", geometries } } };
}

// 1. Every state but Alaska at full 1:500,000 detail, projected once. Kalawao
// is reported with Maui. Districts are cut to county land, so both layers have
// the same outer edge before any simplification.
const projected = out + "projected.topojson";
const fips = JSON.stringify(STATES.map(s => s.fips).filter(f => f !== ALASKA));
mapshaper(
  "-i", shp("cb_2024_us_county_500k"), shp("cb_2024_us_cd119_500k"), "combine-files", "snap",
  "-rename-layers", "counties,cds", "target=*",
  "-filter", `${fips}.includes(STATEFP)`, "target=*",
  // ZZ marks water-only parts that belong to no district.
  "-filter", `CD119FP != "ZZ"`, "target=cds",
  "-each", `GEOID = GEOID == "15005" ? "15009" : GEOID`, "target=counties",
  "-dissolve", "GEOID", "copy-fields=STATEFP", "target=counties",
  // Close tiny gaps and overlaps between neighboring counties, which otherwise
  // collapse differently in each layer when simplified.
  "-clean", "target=counties",
  "-clip", "counties", "target=cds",
  "-proj", "albersusa", "target=*",
  "-o", projected, "target=*", "format=topojson", "id-field=GEOID", "no-quantization",
);
check("Projected", read(projected));

// 2. Per-state detail: counties and districts in one topology.
const km = (m: number) => (m / 1000).toFixed(2) + " km";
const size = (path: string) => `${Math.round(statSync(path).size / 1024)} KB, ${Math.round(gzipSync(readFileSync(path)).length / 1024)} KB gzipped`;
for (const { fips, abbr } of states) {
  const file = `${out}state/${fips}.topojson`;
  if (fips === ALASKA) {
    mapshaper("-i", `${fixtures}state/${fips}.topojson`,
      "-dissolve", "target=counties", "+", "name=cds",
      "-each", `id = "${ALASKA}00"`, "target=cds",
      "-o", file, "target=*", "format=topojson", "id-field=id", "quantization=100000");
  } else {
    mapshaper("-i", projected,
      "-filter", `STATEFP == "${fips}"`, "target=*",
      "-simplify", `interval=${interval}`, "keep-shapes",
      // Simplification can collapse a border sliver differently in each layer.
      "-clip", "counties", "target=cds",
      "-o", file, "target=*", "format=topojson", "id-field=GEOID", "quantization=100000");
  }
  const topology = read(file);
  try {
    adopt(topology, "counties", read(`${fixtures}state/${fips}.topojson`));
    adopt(topology, "cds", only(reference.cd, "cds", fips));
  } catch (error) {
    console.log(`${abbr} (${fips}) FAILED: ${(error as Error).message}`);
    failed = true;
    continue;
  }
  write(file, topology);
  if (!check(`${abbr} (${fips})`, topology)) continue;
  const old = detail(read(`${fixtures}state/${fips}.topojson`), "counties");
  const oldCd = detail(reference.cd, "cds", g => String(g.id).startsWith(fips));
  const now = detail(topology, "counties"), nowCd = detail(topology, "cds");
  console.log(`${abbr} (${fips}) counties ${old.points} → ${now.points} pts, ${km(old.segment)} → ${km(now.segment)}; ` +
    `districts ${oldCd.points} → ${nowCd.points} pts, ${km(oldCd.segment)} → ${km(nowCd.segment)}; ${size(file)}`);
}

// 3. National files, simplified more, with Alaska's current national shapes.
const alaska = out + "alaska.topojson";
mapshaper("-i", fixtures + "national.topojson",
  "-filter", `state == "${ALASKA}"`, "target=counties",
  "-each", "GEOID = id, STATEFP = state", "target=counties",
  "-filter-fields", "GEOID,STATEFP", "target=counties",
  "-rename-layers", "alaska", "target=counties",
  "-o", alaska, "target=alaska", "format=topojson", "no-quantization");
const combined = out + "national-check.topojson";
const nation = { counties: out + "national.topojson", cd: out + "cd.topojson" };
mapshaper("-i", projected, alaska, "combine-files",
  "-dissolve", "target=alaska", "+", "name=alaskacd",
  "-each", `GEOID = "${ALASKA}00", STATEFP = "${ALASKA}"`, "target=alaskacd",
  "-merge-layers", "target=counties,alaska", "name=counties", "force",
  "-merge-layers", "target=cds,alaskacd", "name=cds", "force",
  "-simplify", `interval=${national}`, "keep-shapes",
  "-clip", "counties", "target=cds",
  "-dissolve", "STATEFP", "target=counties", "+", "name=states",
  "-each", "GEOID = STATEFP", "target=states",
  "-o", combined, "target=*", "format=topojson", "id-field=GEOID", "quantization=1000000",
  "-o", nation.counties, "target=counties,states", "format=topojson", "id-field=GEOID", "quantization=100000",
  "-o", nation.cd, "target=cds", "format=topojson", "id-field=GEOID", "quantization=100000");
check("National", read(combined));
try {
  const counties = read(nation.counties);
  adopt(counties, "counties", reference.national);
  adopt(counties, "states", reference.national);
  write(nation.counties, counties);
  write(nation.cd, adopt(read(nation.cd), "cds", reference.cd));
} catch (error) {
  console.log(`National FAILED: ${(error as Error).message}`);
  failed = true;
}
const nationalOld = detail(reference.national, "counties"), nationalNow = detail(read(nation.counties), "counties");
const cdOld = detail(reference.cd, "cds"), cdNow = detail(read(nation.cd), "cds");
console.log(`National counties ${nationalOld.points} → ${nationalNow.points} pts; ${Math.round(statSync(fixtures + "national.topojson").size / 1024)} KB → ${size(nation.counties)}`);
console.log(`National districts ${cdOld.points} → ${cdNow.points} pts; ${Math.round(statSync(fixtures + "cd.topojson").size / 1024)} KB → ${size(nation.cd)}`);

if (failed) process.exit(1);
if (install) {
  copyFileSync(nation.counties, fixtures + "national.topojson");
  copyFileSync(nation.cd, fixtures + "cd.topojson");
  for (const { fips } of STATES) copyFileSync(`${out}state/${fips}.topojson`, `${fixtures}state/${fips}.topojson`);
  console.log(`Installed ${STATES.length + 2} files in ${fixtures}`);
}
