// Build shoreline detail for focused maps using bays, estuaries and sea water
// from the Census Bureau's TIGER/Line area water, per county.
//
//   node --experimental-strip-types sources/census-water/build.ts [NY,NJ,...] [--min 0.5] [--install]
//
// Writes dist/census-water/state/<fips>.topojson, each clipped to that state's
// land in apps/components/public/geo/shapes. With every state built, --install
// copies them to apps/components/public/geo/water.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { STATES } from "../boundaries/states.ts";

const MAPSHAPER = "mapshaper@0.8.10";
const BASE = "https://www2.census.gov/geo/tiger/TIGER2024/AREAWATER/";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const raw = here("../../raw/census-water/");
const out = here("../../dist/census-water/");
const installed = here("../../../apps/components/public/geo/water/");

const args = process.argv.slice(2);
const options = new Set(["--min", "--interval"]);
function option(name: string, fallback: number) {
  const i = args.indexOf(name);
  const value = i >= 0 ? Number(args[i + 1]) : fallback;
  if (!(value > 0)) throw new Error(`${name} must be a positive number`);
  return value;
}
// Minimum area on each side of the shoreline (km²) and simplification in meters.
const minArea = option("--min", 0.5) * 1e6;
const interval = option("--interval", 100);
// TIGER classifies the tidal channels around New York Harbor as rivers.
// Include just these 2024 segments so the islands keep their shorelines
// without following the Hudson inland.
const harborChannels = [
  "1105045104832", "110391537911", "110391537910", "110425940558", "1102217390589", // East River
  "1102217391156", // Harlem River
  "1108476069010", "110391537963", "1108476069011", "110710499727", // lower Hudson
  "1102216831034", "110534559536", "110451071467", "1102217893657", // Arthur Kill and Kill Van Kull
  "110422546283", "110422546327", // Jamaica Bay channels
];
const land = here("../../../apps/components/public/geo/shapes/state/");
const install = args.includes("--install");
const list = args.find((a, i) => !a.startsWith("--") && !options.has(args[i - 1]));
const states = list ? list.split(",").map(abbr => {
  const s = STATES.find(s => s.abbr === abbr.trim().toUpperCase());
  if (!s) throw new Error(`Unknown state ${abbr}`);
  return s;
}) : STATES;
if (install && states.length !== STATES.length) throw new Error("--install needs every state");

// One zip per county. inputs.json pins every file by SHA-256; files missing from
// it are downloaded, hashed and added, so a first run records the pins.
const pinsFile = here("./inputs.json");
const pins: { base: string; files: Record<string, string> } = existsSync(pinsFile)
  ? JSON.parse(readFileSync(pinsFile, "utf8")) : { base: BASE, files: {} };
if (pins.base !== BASE) throw new Error(`inputs.json is for ${pins.base}`);
mkdirSync(raw + "zip", { recursive: true });
const listing = () => execFileSync("curl", ["-sSfL", BASE], { encoding: "utf8", maxBuffer: 1 << 26 });
// Every state has water, so a state with no pins has not been fetched yet.
let names: string[] = Object.keys(pins.files);
const wanted = new Set(states.map(s => s.fips));
const pinned = new Set(names.map(n => n.slice(8, 10)));
if ([...wanted].some(f => !pinned.has(f))) names = [...new Set([...names, ...(listing().match(/tl_2024_\d{5}_areawater\.zip/g) ?? [])])];
let added = 0;
for (const name of names.filter(n => wanted.has(n.slice(8, 10))).sort()) {
  const zip = raw + "zip/" + name;
  // The Census server sometimes answers with an HTML page, so test each zip before pinning it.
  const valid = () => { try { execFileSync("unzip", ["-tqq", zip], { stdio: "ignore" }); return true; } catch { return false; } };
  for (let attempt = 0; !existsSync(zip) || !valid(); attempt++) {
    if (attempt === 3) throw new Error(`${name}: not a zip after 3 downloads`);
    execFileSync("curl", ["-sSfL", "--retry", "3", "-o", zip, BASE + name]);
  }
  const sha = createHash("sha256").update(readFileSync(zip)).digest("hex");
  if (!pins.files[name]) { pins.files[name] = sha; added++; }
  else if (pins.files[name] !== sha) throw new Error(`${name}: expected sha256 ${pins.files[name]}, got ${sha}`);
}
if (added) {
  pins.files = Object.fromEntries(Object.entries(pins.files).sort(([a], [b]) => a < b ? -1 : 1));
  writeFileSync(pinsFile, JSON.stringify(pins, null, 1) + "\n");
  console.log(`Pinned ${added} new files in inputs.json`);
}

const mapshaper = (...commands: string[]) =>
  execFileSync("pnpm", ["dlx", MAPSHAPER, "-quiet", ...commands], { stdio: ["ignore", "ignore", "inherit"], maxBuffer: 1 << 26 });
const size = (path: string) => `${Math.round(statSync(path).size / 1024)} KB, ${Math.round(gzipSync(readFileSync(path)).length / 1024)} KB gzipped`;
mkdirSync(out + "state", { recursive: true });

for (const { fips, abbr } of states) {
  const zips = Object.keys(pins.files).filter(n => n.slice(8, 10) === fips);
  const shp = raw + "shp/" + fips + "/";
  if (!existsSync(shp)) {
    // Extract beside it and rename, so an interrupted run leaves nothing half done.
    rmSync(shp.slice(0, -1) + ".part", { recursive: true, force: true });
    mkdirSync(shp.slice(0, -1) + ".part", { recursive: true });
    for (const zip of zips) execFileSync("unzip", ["-oq", raw + "zip/" + zip, "-d", shp.slice(0, -1) + ".part"]);
    renameSync(shp.slice(0, -1) + ".part", shp);
  }
  const inputs = readdirSync(shp).filter(f => f.endsWith(".shp")).map(f => shp + f);
  const file = `${out}state/${fips}.topojson`;
  mapshaper("-i", ...inputs, "combine-files", "snap",
    "-merge-layers", "force", "name=water",
    // Join bays and estuaries (H2051) to the sea (H2053) across county lines.
    "-filter", `MTFCC === "H2051" || MTFCC === "H2053" || ${JSON.stringify(harborChannels)}.includes(HYDROID)`,
    "-dissolve", "-explode",
    "-proj", "albersusa",
    "-simplify", `interval=${interval}`,
    "-each", "beforeClip = this.area",
    // Inland lakes have bays too. Keep only bodies that extend beyond the
    // state's land, then discard tiny fragments on the land side of the clip.
    "-i", land + fips + ".topojson",
    "-clip", "target=water", "source=counties",
    "-filter", `beforeClip - this.area > ${minArea}`,
    "-explode",
    "-filter", `this.area > ${minArea}`,
    "-each", `state = "${fips}", delete beforeClip`,
    "-o", file, "target=water", "format=topojson", "quantization=100000");
  const features = JSON.parse(readFileSync(file, "utf8")).objects.water?.geometries?.length ?? 0;
  console.log(`${abbr} (${fips}) ${zips.length} counties → ${features} water features, ${size(file)}`);
}

if (install) {
  rmSync(installed, { recursive: true, force: true });
  mkdirSync(installed + "state", { recursive: true });
  for (const { fips } of STATES) copyFileSync(`${out}state/${fips}.topojson`, `${installed}state/${fips}.topojson`);
  console.log(`Installed ${STATES.length} files in ${installed}`);
}
