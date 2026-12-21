import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { changes, cycles, validatePlan } from "./index.ts";

const raw = resolve(import.meta.dirname, "../../raw/census-shapes");
const out = resolve(import.meta.dirname, "../../dist/election-districts");
const pins: Record<string, [string, string]> = JSON.parse(readFileSync(resolve(import.meta.dirname, "inputs.json"), "utf8"));
mkdirSync(raw, { recursive: true });
mkdirSync(out, { recursive: true });

for (const [name, [url, digest]] of Object.entries(pins)) {
  const zip = resolve(raw, name + ".zip");
  if (!existsSync(zip)) execFileSync("curl", ["-fsSL", "--retry", "3", "-o", zip, url]);
  if (createHash("sha256").update(readFileSync(zip)).digest("hex") !== digest) {
    throw Error("Unexpected source checksum " + name);
  }
  execFileSync("unzip", ["-oq", zip, "-d", resolve(raw, name)]);
}

function shape(...args: string[]) {
  execFileSync("pnpm", ["dlx", "mapshaper@0.8.10", "-quiet", ...args], { cwd: raw, stdio: "inherit" });
}
const shp = (name: string) => name + "/" + name + ".shp";
const plans: Record<number, Record<string, string>> = {};
for (const year of cycles) {
  const base = year === 2020 || year === 2026 ? year - 2 : year;
  const original = shp("cb_" + base + "_us_cd" + (115 + (base - 2016) / 2) + "_500k");
  let inputs = [original];
  if (base !== year) {
    const replace = JSON.stringify(changes[year]) + ".includes(STATEFP)";
    // Clip full TIGER water areas and the NC plan to the base shoreline.
    shape("-i", original, "-filter", replace, "-dissolve", "-o", "force", "coast.shp");
    shape("-i", original, "-filter", "!(" + replace + ")", "-filter-fields", "GEOID,STATEFP",
      "-o", "force", "unchanged.shp");
    const updates = year === 2020
      ? ["nc2020/C-Goodwin-A-1-TC.shp", "-proj", "wgs84", "-each",
        'STATEFP="37", GEOID="37"+("0"+Number(DISTRICT)).slice(-2)']
      : [...changes[year].map(id => shp("tl_2026_" + id + "_cd120")), "merge-files"];
    shape("-i", ...updates, "-filter-fields", "GEOID,STATEFP", "-clip", "coast.shp",
      "-o", "force", "changed.shp");
    inputs = ["unchanged.shp", "changed.shp", "merge-files"];
  }
  const file = resolve(out, year + ".topojson");
  shape("-i", ...inputs, "-filter", 'Number(STATEFP) <= 56 && /^\\d{4}$/.test(GEOID)',
    "-proj", "albersusa", "-simplify", "interval=450", "keep-shapes",
    "-each", "id=GEOID, state=STATEFP", "-filter-fields", "id,state", "-rename-layers", "cds",
    "-o", "force", file, "format=topojson", "id-field=id", "quantization=100000");
  const { geometries } = JSON.parse(readFileSync(file, "utf8")).objects.cds;
  plans[year] = validatePlan(year, geometries);
  console.log(year, Object.keys(plans[year]).length, "voting districts");
}
writeFileSync(resolve(out, "plans.json"), JSON.stringify(plans) + "\n");
