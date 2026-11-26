// Builds map geometry from Census 2024 cartographic boundary files:
//   geo/shapes/national.topojson   simplified counties + states (one file)
//   geo/shapes/state/{fips}.topojson   detailed counties for one state
//   geo/shapes/cd.topojson         119th Congress districts, simplified
// All pre-projected to Albers USA (AK/HI insets), so clients draw x/y directly.
// Feature ids match core geography ids: county FIPS, "02-HD01".. for Alaska,
// state FIPS, and CD GEOID ("0601").
//
// Alaska uses state house districts instead of boroughs because that is how
// its results are reported. Kalawao, HI is merged into Maui for the same reason.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tableFromIPC } from '@uwdata/flechette';
import mapshaper from 'mapshaper';
import { feature } from 'topojson-client';
import { topology } from 'topojson-server';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { STATES } from './states.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'pipeline', 'raw', 'shp');
const OUT = join(ROOT, 'data', 'geo', 'shapes');
const CENSUS = 'https://www2.census.gov/geo/tiger/GENZ2024/shp';
const FILES = { county: 'cb_2024_us_county_500k', akHouse: 'cb_2024_02_sldl_500k', cd: 'cb_2024_us_cd119_500k' };

// Simplification, as % of vertices retained (Visvalingam, weighted).
const NATIONAL_KEEP = '4%';
const STATE_KEEP = '30%';
const CD_KEEP = '6%';

async function download() {
  await mkdir(RAW, { recursive: true });
  for (const f of Object.values(FILES)) {
    const path = join(RAW, `${f}.zip`);
    if (existsSync(path)) continue;
    const res = await fetch(`${CENSUS}/${f}.zip`);
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    await writeFile(path, new Uint8Array(await res.arrayBuffer()));
  }
}

const stateList = JSON.stringify(STATES.map(s => s.fips));
const zip = (f: string) => join(RAW, `${f}.zip`);

/** Loads counties (minus AK boroughs) + AK house districts as one projected `counties` layer. */
const unitsInput = [
  `-i ${zip(FILES.county)} ${zip(FILES.akHouse)} combine-files`,
  `-filter target=${FILES.county} '${stateList}.includes(STATEFP) && STATEFP !== "02"'`,
  // Kalawao (15005) has no polling place; its votes are counted in Maui (15009).
  `-each target=${FILES.county} 'id=GEOID === "15005" ? "15009" : GEOID, name=id === "15009" ? "Maui County" : NAMELSAD, state=STATEFP'`,
  `-each target=${FILES.akHouse} 'id="02-HD"+SLDLST.slice(1), name=NAMELSAD, state=STATEFP'`,
  `-filter-fields target=* id,name,state`,
  `-merge-layers target=* name=counties`,
  `-dissolve id copy-fields=name,state`,
  `-proj albersusa`,
].join(' ');

const run = (cmd: string) => mapshaper.runCommands(cmd.replace(/\s+/g, ' '));

await download();
await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'state'), { recursive: true });

await run(`${unitsInput}
  -simplify ${NATIONAL_KEEP} weighted keep-shapes
  -clean
  -dissolve state target=counties + name=states copy-fields=state
  -each target=states 'id=state'
  -o ${join(OUT, 'national.topojson')} target=counties,states format=topojson quantization=100000 id-field=id`);

// -split writes every state as a layer of one topology; split that into one file
// per state so each re-quantizes to its own (much smaller) extent.
const allStates = join(RAW, 'state-detail.topojson');
await run(`${unitsInput}
  -simplify ${STATE_KEEP} weighted keep-shapes
  -clean
  -split state
  -o ${allStates} format=topojson id-field=id`);
const combined = JSON.parse(await readFile(allStates, 'utf8')) as Topology;
for (const fips of Object.keys(combined.objects)) {
  const counties = feature(combined, combined.objects[fips] as GeometryCollection);
  await writeFile(join(OUT, 'state', `${fips}.topojson`), JSON.stringify(topology({ counties }, 1e5)));
}

await run(`-i ${zip(FILES.cd)}
  -filter '${stateList}.includes(STATEFP)'
  -each 'id=GEOID, name=NAMELSAD, state=STATEFP'
  -filter-fields id,name,state
  -proj albersusa
  -simplify ${CD_KEEP} weighted keep-shapes
  -clean
  -rename-layers cds
  -o ${join(OUT, 'cd.topojson')} format=topojson quantization=100000 id-field=id`);

const stateFiles = (await readdir(join(OUT, 'state'))).sort();

// Register shapes in the manifest written by build-results.ts.
const manifestPath = join(ROOT, 'data', 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.shapes = {
  projection: 'albersusa',
  national: { file: 'geo/shapes/national.topojson', objects: { counties: 'county', states: 'state' } },
  stateDetail: { file: 'geo/shapes/state/{state}.topojson', objects: { counties: 'county' } },
  cd: { file: 'geo/shapes/cd.topojson', objects: { cds: 'cd' } },
};
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log(`wrote national.topojson, cd.topojson, ${stateFiles.length} state files: ${stateFiles.slice(0, 3).join(', ')}…`);

// Every results unit must have exactly one shape, and vice versa.
const countyIds = new Set(
  tableFromIPC(await readFile(join(ROOT, 'data', 'geo', 'county.arrow'))).getChild('id').toArray() as string[],
);
const national = JSON.parse(await readFile(join(OUT, 'national.topojson'), 'utf8')) as Topology;
const shapeIds = (national.objects.counties as GeometryCollection).geometries.map(g => String(g.id));
const dupes = shapeIds.filter((id, i) => shapeIds.indexOf(id) !== i);
const noShape = [...countyIds].filter(id => !shapeIds.includes(id));
const noResult = shapeIds.filter(id => !countyIds.has(id));
if (dupes.length || noShape.length || noResult.length) {
  throw new Error(`shape/result mismatch:\n  duplicate shapes: ${dupes}\n  no shape: ${noShape}\n  no results: ${noResult}`);
}
console.log(`ids match: ${shapeIds.length} county units`);
