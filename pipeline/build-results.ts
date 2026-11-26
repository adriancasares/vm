// Builds presidential results and the geography tables:
//   geo/state.arrow, geo/county.arrow,
//   results/president-{year}-{state,county}.arrow, manifest.json
//
// Sources (county-level):
//   2020, 2024: tonmcg/US_County_Level_Election_Results_08-24.
//   2008–2016:  MEDSL County Presidential Returns 2000-2024 (certified counts).
//               tonmcg's files for these years are election-night counts.
// State results are summed from all reported units, including statewide-only
// rows (e.g. Connecticut write-ins) that belong to no county.
//
// The county geography is the current (2024) set of reporting units. Earlier
// years only include units whose boundaries are unchanged; see YEARS.
import { tableFromArrays, utf8, int32 } from '@uwdata/flechette';
import { cached, COUNTY_RENAMES, resultsTable, updateManifest, write } from './common.ts';
import { APPORTIONMENTS, STATES, type Apportionment } from './states.ts';
const tonmcgUrl = (year: number) =>
  `https://raw.githubusercontent.com/tonmcg/US_County_Level_Election_Results_08-24/master/${year}_US_County_Level_Presidential_Results.csv`;
// The Dataverse copy needs an interactive guestbook form, so the pipeline reads a byte-identical
// public mirror (version 20250821); validate() checks totals against the certified results.
const MEDSL_DOI = 'https://doi.org/10.7910/DVN/VOQCHQ';
const MEDSL_MIRROR = 'https://raw.githubusercontent.com/dallasmattheu-cmyk/1-2000-2024countypresdata/main/2000-2024countypresdata_.csv';
// MEDSL 2012 puts New York's fusion-line votes (Working Families for Obama, Conservative for Romney)
// under OTHER. This pinned revision's county table has each candidate's all-line total.
const NY_2012_WIKI = 'https://en.wikipedia.org/w/index.php?title=2012_United_States_presidential_election_in_New_York&oldid=1387373309&action=raw';

interface YearSpec {
  year: number;
  source: 'tonmcg' | 'medsl';
  parties: { dem: string; rep: string };
  /** Census whose apportionment set this election's electoral votes. */
  apportionment: Apportionment;
  /** States whose county-level units don't match the current geography; state totals only. */
  stateOnly: Record<string, string>;
  /** Certified national two-party votes; the build fails if the source is off by more than 0.2%. */
  certified: { dem: number; rep: number };
}

const OLD_STATE_ONLY = {
  '02': 'Alaska reported by pre-2022 state house districts',
  '09': 'Connecticut reported by its former counties, not planning regions',
};

const CURRENT = 2024;
const YEARS: YearSpec[] = [
  { year: 2024, source: 'tonmcg', parties: { dem: 'Harris', rep: 'Trump' }, apportionment: 2020, stateOnly: {}, certified: { dem: 75_017_613, rep: 77_302_580 } },
  { year: 2020, source: 'tonmcg', parties: { dem: 'Biden', rep: 'Trump' }, apportionment: 2010, stateOnly: OLD_STATE_ONLY, certified: { dem: 81_283_501, rep: 74_223_975 } },
  { year: 2016, source: 'medsl', parties: { dem: 'Clinton', rep: 'Trump' }, apportionment: 2010, stateOnly: OLD_STATE_ONLY, certified: { dem: 65_853_514, rep: 62_984_828 } },
  { year: 2012, source: 'medsl', parties: { dem: 'Obama', rep: 'Romney' }, apportionment: 2010, stateOnly: OLD_STATE_ONLY, certified: { dem: 65_915_795, rep: 60_933_504 } },
  { year: 2008, source: 'medsl', parties: { dem: 'Obama', rep: 'McCain' }, apportionment: 2000, stateOnly: OLD_STATE_ONLY, certified: { dem: 69_498_516, rep: 59_948_323 } },
];
const sourceUrl = (spec: YearSpec) => (spec.source === 'medsl' ? MEDSL_DOI : tonmcgUrl(spec.year));

/** `kind: 'statewide'` units hold votes reported for no county; they count toward state totals only. */
type Unit = { id: string; name: string; parent: string; kind: string; dem: number; rep: number; total: number };

async function load(spec: YearSpec): Promise<Unit[]> {
  if (spec.source === 'tonmcg') return normalizeTonmcg(await cached(`tonmcg-${spec.year}-county-president.csv`, tonmcgUrl(spec.year)));
  const units = normalizeMedsl(await cached('medsl-mirror-countypres-2000-2024.csv', MEDSL_MIRROR), spec.year);
  if (spec.year === 2012) patchNy2012(units, await cached('wiki-ny-2012.txt', NY_2012_WIKI));
  return units;
}

function normalizeTonmcg(csv: string): Unit[] {
  const lines = csv.trim().split('\n');
  const header = lines[0].split(',');
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`missing column ${name}`);
    return i;
  };
  const [iFips, iName, iGop, iDem, iTotal] = ['county_fips', 'county_name', 'votes_gop', 'votes_dem', 'total_votes'].map(col);

  const units = new Map<string, Unit>();
  for (const line of lines.slice(1)) {
    const f = line.split(',');
    const fips = f[iFips].padStart(5, '0');
    const state = fips.slice(0, 2);
    let id = fips;
    let name = f[iName];
    let kind = 'county';
    if (state === '02') {
      // Source reuses borough-style FIPS for house districts; those collide with real borough FIPS.
      id = `02-HD${fips.slice(3)}`;
      kind = 'ak_house_district';
    } else if (state === '11') {
      // 2024 splits DC into wards with fake FIPS 11001–11008; merge into DC (11001).
      id = '11001';
      name = 'District of Columbia';
      kind = 'dc';
    } else if (state === '09') {
      kind = 'ct_planning_region';
    }
    const u = units.get(id) ?? { id, name, parent: state, kind, dem: 0, rep: 0, total: 0 };
    u.dem += Number(f[iDem]);
    u.rep += Number(f[iGop]);
    u.total += Number(f[iTotal]);
    units.set(id, u);
  }
  return [...units.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

function normalizeMedsl(csv: string, year: number): Unit[] {
  const lines = csv.trim().split('\n');
  const header = lines[0].split(',');
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`missing column ${name}`);
    return i;
  };
  const [iYear, iState, iCounty, iFips, iParty, iVotes, iMode] = ['year', 'state_po', 'county_name', 'county_fips', 'party', 'candidatevotes', 'mode'].map(col);
  const fipsByAbbr = new Map(STATES.map(s => [s.abbr, s.fips]));
  const units = new Map<string, Unit>();
  for (const line of lines.slice(1)) {
    const f = line.split(',');
    if (f.length !== header.length) throw new Error(`MEDSL: malformed row: ${line}`);
    if (Number(f[iYear]) !== year) continue;
    if (f[iMode] !== 'TOTAL') throw new Error(`MEDSL ${year}: unexpected mode ${f[iMode]}`);
    const state = fipsByAbbr.get(f[iState]);
    if (!state) throw new Error(`MEDSL ${year}: unknown state ${f[iState]}`);
    // Rows with no FIPS are statewide-only (CT write-ins, ME overseas ballots, RI federal precinct).
    const raw = f[iFips] ? String(Math.round(Number(f[iFips]))).padStart(5, '0') : '';
    const fips = COUNTY_RENAMES[raw] ?? raw;
    const statewide = !fips || state === '02';
    const id = statewide ? `${state}-statewide` : fips;
    if (!statewide && fips.slice(0, 2) !== state) throw new Error(`MEDSL ${year}: ${fips} is not in ${f[iState]}`);
    const u = units.get(id) ?? { id, name: statewide ? 'Statewide' : titleCase(f[iCounty]), parent: state, kind: statewide ? 'statewide' : 'county', dem: 0, rep: 0, total: 0 };
    const votes = Number(f[iVotes]);
    if (f[iParty] === 'DEMOCRAT') u.dem += votes;
    else if (f[iParty] === 'REPUBLICAN') u.rep += votes;
    u.total += votes;
    units.set(id, u);
  }
  return [...units.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());

/** Replaces New York 2012 county votes with the wiki table's, which include fusion lines. */
function patchNy2012(units: Unit[], wikitext: string) {
  const section = wikitext.slice(wikitext.indexOf('====By county===='));
  const table = section.slice(0, section.indexOf('\n|}'));
  const rows = table.split('\n|-').slice(1).filter(r => r.includes('[['));
  const byName = new Map(units.filter(u => u.parent === '36').map(u => [u.name.replace(/ County$/, '').toLowerCase(), u]));
  const key = (name: string) => name.toLowerCase().replace(/^saint /, 'st. ');
  for (const k of [...byName.keys()]) byName.set(key(k), byName.get(k)!);
  let patched = 0;
  for (const row of rows) {
    const name = row.match(/\[\[[^|\]]+\|([^\]]+)\]\]/)?.[1];
    const cells = row.split('\n').filter(c => c.startsWith('|')).map(c => c.replace(/^\|.*\|\s*/, '').trim());
    if (!name) continue;
    const u = byName.get(key(name));
    if (!u) throw new Error(`NY 2012: unknown county ${name}`);
    const n = (i: number) => Number(cells[i].replace(/[,−]/g, ''));
    const [dem, rep, total] = [n(1), n(3), n(9)];
    // County totals differ slightly from MEDSL's (≤1%); use one source per county so other ≥ 0.
    if (Math.abs(total / u.total - 1) > 0.02 || dem + rep > total) throw new Error(`NY 2012 ${name}: ${dem}/${rep}/${total} vs MEDSL total ${u.total}`);
    Object.assign(u, { dem, rep, total });
    patched++;
  }
  if (patched !== 62) throw new Error(`NY 2012: patched ${patched} of 62 counties`);
}

function validate(spec: YearSpec, units: Unit[]) {
  const { year } = spec;
  const errors: string[] = [];
  const stateIds = new Set(STATES.map(s => s.fips));
  for (const u of units) {
    if (!stateIds.has(u.parent)) errors.push(`${u.id}: unknown state ${u.parent}`);
    if (![u.dem, u.rep, u.total].every(Number.isInteger)) errors.push(`${u.id}: non-integer votes`);
    if (u.dem + u.rep > u.total) errors.push(`${u.id}: dem+rep exceeds total`);
  }
  const covered = new Set(units.map(u => u.parent));
  for (const s of STATES) if (!covered.has(s.fips)) errors.push(`no units for ${s.abbr}`);
  for (const party of ['dem', 'rep'] as const) {
    const sum = units.reduce((a, u) => a + u[party], 0);
    const off = sum / spec.certified[party] - 1;
    if (Math.abs(off) > 0.002) errors.push(`national ${party} ${sum} is ${(off * 100).toFixed(2)}% off certified ${spec.certified[party]}`);
  }
  if (errors.length) throw new Error(`${year} validation failed:\n  ${errors.join('\n  ')}`);
}

function sumByState(units: Unit[]) {
  return STATES.map(s => {
    const mine = units.filter(u => u.parent === s.fips);
    return {
      id: s.fips,
      dem: mine.reduce((a, u) => a + u.dem, 0),
      rep: mine.reduce((a, u) => a + u.rep, 0),
      total: mine.reduce((a, u) => a + u.total, 0),
    };
  });
}

for (const a of APPORTIONMENTS) {
  if (STATES.reduce((n, s) => n + s.ev[a], 0) !== 538) throw new Error(`${a} electoral votes do not sum to 538`);
}

const byYear = new Map<number, Unit[]>();
for (const spec of YEARS) {
  const units = await load(spec);
  validate(spec, units);
  byYear.set(spec.year, units);
}

// The geography is defined by the current year's reporting units.
const geoUnits = byYear.get(CURRENT)!;
const geoIds = new Set(geoUnits.map(u => u.id));
await write(
  'geo/state.arrow',
  tableFromArrays(
    {
      id: STATES.map(s => s.fips),
      abbr: STATES.map(s => s.abbr),
      name: STATES.map(s => s.name),
      ...Object.fromEntries(APPORTIONMENTS.map(a => [`ev_${a}`, Int32Array.from(STATES, s => s.ev[a])])),
    },
    {
      types: {
        id: utf8(), abbr: utf8(), name: utf8(),
        ...Object.fromEntries(APPORTIONMENTS.map(a => [`ev_${a}`, int32()])),
      },
    },
  ),
);
await write(
  'geo/county.arrow',
  tableFromArrays(
    {
      id: geoUnits.map(u => u.id),
      name: geoUnits.map(u => u.name),
      parent: geoUnits.map(u => u.parent),
      kind: geoUnits.map(u => u.kind),
    },
    { types: { id: utf8(), name: utf8(), parent: utf8(), kind: utf8() } },
  ),
);

const results = [];
for (const spec of YEARS) {
  const units = byYear.get(spec.year)!;
  const states = sumByState(units);
  const countyUnits = units.filter(u => !(u.parent in spec.stateOnly) && u.kind !== 'statewide');
  const unknown = countyUnits.filter(u => !geoIds.has(u.id)).map(u => u.id);
  if (unknown.length) throw new Error(`${spec.year}: county units not in the current geography: ${unknown.join(', ')}`);

  const base = `results/president-${spec.year}`;
  await write(`${base}-state.arrow`, resultsTable(states));
  await write(`${base}-county.arrow`, resultsTable(countyUnits));

  const notes = [
    ...(spec.year === CURRENT
      ? ['AK reported by state house district (ids 02-HD01..02-HD40)', 'CT reported by 2022 planning regions', 'DC wards merged into 11001']
      : []),
    ...Object.values(spec.stateOnly).map(n => `${n}; county level omitted`),
  ];
  results.push({
    office: 'president',
    year: spec.year,
    parties: spec.parties,
    apportionment: spec.apportionment,
    source: sourceUrl(spec),
    levels: {
      state: { table: `${base}-state.arrow`, derivedFrom: 'county' },
      county: { table: `${base}-county.arrow`, ...(notes.length ? { notes } : {}) },
    },
  });

  const sum = (k: 'dem' | 'rep' | 'total') => states.reduce((a, s) => a + s[k], 0).toLocaleString();
  console.log(`${spec.year}: ${countyUnits.length}/${geoUnits.length} county units; national dem ${sum('dem')}, rep ${sum('rep')}, total ${sum('total')}`);
}

await updateManifest('president', results, {
  geographies: {
    state: { table: 'geo/state.arrow' },
    county: { table: 'geo/county.arrow', parent: 'state' },
  },
});
