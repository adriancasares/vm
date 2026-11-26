// Builds U.S. Senate results: results/senate-{year}-{state,county}.arrow, and
// the senate entries in manifest.json. Run after build-results.ts (it reads the
// county geography).
//
// Sources (MEDSL):
//   State level: U.S. Senate statewide 1976–2024 (certified totals).
//   County level: precinct returns (2016–2022) or county returns (2024), summed
//   by county. A state's county level is kept only if its sums match the
//   statewide totals within 1%; otherwise the state has state totals only.
//
// Rules:
//   - One race per state and year. Specials are used only when the regular race
//     doesn't qualify (e.g. NE 2024, where the regular race had no Democrat).
//   - A race qualifies when it has both a Democratic and a Republican candidate.
//     Same-party runoffs (CA 2016, 2018) and races with no Democrat (AR 2020,
//     UT 2022) are omitted. Independents who caucus with Democrats (Sanders,
//     King) count as Democratic; the nominal Democrat in those races counts as other.
//   - Votes are credited to candidates, not party lines, so fusion-line votes
//     (e.g. Working Families in CT and NY) go to the major-party candidate.
//   - Jungle primaries (LA, GA special 2020) sum all candidates of each party.
//   - General-election rounds only; runoffs are excluded.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tableFromIPC } from '@uwdata/flechette';
import { cachedPath, COUNTY_RENAMES, OUT, resultsTable, updateManifest, write } from './common.ts';
import { records } from './csv.ts';
import { STATES } from './states.ts';

const DATAVERSE = (id: number) => `https://dataverse.harvard.edu/api/access/datafile/${id}?format=original`;
const STATEWIDE = { file: 'medsl-senate-state-1976-2024.tab', url: DATAVERSE(13887039), doi: 'https://doi.org/10.7910/DVN/PEJ5QU' };
// Dataverse requires a guestbook form for most of these, so the GitHub copies MEDSL
// published before migrating are used where available (2020: the last commit before the migration, byte-identical to the final release).
const SOURCES: Record<number, { file: string; url: string; entry?: string; doi: string }> = {
  2024: { file: 'medsl-2024-senate-county.csv', url: 'https://raw.githubusercontent.com/MEDSL/2024-elections-official/main/2024-senate-county.csv', doi: 'https://doi.org/10.7910/DVN/ZCM3BN' },
  2022: { file: 'medsl-2022-senate-precinct.tab', url: DATAVERSE(13996913), doi: 'https://doi.org/10.7910/DVN/IAD3XR' },
  2020: { file: 'medsl-2020-senate-precinct.zip', entry: 'SENATE_precinct_general.csv', url: 'https://raw.githubusercontent.com/MEDSL/2020-elections-official/ad22f37e3f1e3355f078ba5a1efce6c221333ef1/SENATE/SENATE_precinct_general.zip', doi: 'https://doi.org/10.7910/DVN/ER9XTV' },
  2018: { file: 'medsl-2018-senate-precinct.zip', entry: 'SENATE_precinct_general.csv', url: 'https://raw.githubusercontent.com/MEDSL/2018-elections-official/master/SENATE/SENATE_precinct_general.zip', doi: 'https://doi.org/10.7910/DVN/DGNAFS' },
  2016: { file: 'medsl-2016-senate-precinct.zip', entry: '2016-precinct-senate.csv', url: 'https://raw.githubusercontent.com/MEDSL/official-precinct-returns/master/2016-precinct-senate/2016-precinct-senate.zip', doi: 'https://doi.org/10.7910/DVN/NLTQAD' },
};
const YEARS = [2024, 2022, 2020, 2018, 2016];
/** Independents counted as Democratic, by state and year: they caucus with Senate Democrats. */
const CAUCUS_DEMOCRATS: Record<string, RegExp> = { 'VT-2018': /\bSANDERS\b/, 'VT-2024': /\bSANDERS\b/, 'ME-2018': /\bANGUS\b.*\bKING\b/, 'ME-2024': /\bANGUS\b.*\bKING\b/ };
/** Alaska reports by state house district, not county; old districts don't match the geography. */
const STATE_ONLY: Record<string, string> = { '02': 'Alaska reports by state house district' };
/** Tally rows that are not votes for a candidate. */
const NOT_A_CANDIDATE = /^(UNDER ?VOTES?|OVER ?VOTES?|BLANK( VOTES)?|BLANKS|PUBLIC COUNTER|FEDERAL BALLOTS|BALLOTS CAST|TOTAL( VOTES)?( CAST)?|REGISTERED VOTERS|SPOILED|VOID|REJECTED)$/;

/** New Hampshire's cities have no county FIPS in the 2016 precinct file. */
const NH_CITIES: Record<string, string> = {
  BERLIN: '33007', CLAREMONT: '33019', CONCORD: '33013', DOVER: '33017', FRANKLIN: '33013', KEENE: '33005', LACONIA: '33001',
  LEBANON: '33009', MANCHESTER: '33011', NASHUA: '33011', PORTSMOUTH: '33015', ROCHESTER: '33017', SOMERSWORTH: '33017',
};
/** Miscoded counties: Yates, NY is 36122 in 2016 (no county has that code). */
const SENATE_RENAMES: Record<string, string> = { '36122': '36123' };

type Party = 'dem' | 'rep' | 'other';
/** `unit` identifies the reporting unit (precinct) for de-duplicating vote modes; '' when there is none. */
interface Row { state: string; county: string; unit: string; mode: string; candidate: string; party: Party; labeled: boolean; special: boolean; votes: number }

const fipsByAbbr = new Map(STATES.map(s => [s.abbr, s.fips]));
const abbrByFips = new Map(STATES.map(s => [s.fips, s.abbr]));

function partyOf(simplified = '', detailed = ''): Party {
  const [s, d] = [simplified.trim().toUpperCase(), detailed.trim().toUpperCase()];
  if (s === 'DEMOCRAT' || /^DEMOCRAT(IC)?($|[- ])(?!SOCIALIST)/.test(d) || d === 'PREFERS DEMOCRATIC PARTY') return 'dem';
  if (s === 'REPUBLICAN' || /^REPUBLICAN($| PARTY)/.test(d) || d === 'PREFERS REPUBLICAN PARTY') return 'rep';
  return 'other';
}

/** Normalizes one source row; undefined for rows outside the Senate general election or not votes. */
function normalize(r: Record<string, string>, year: number): Row | undefined {
  const office = (r.office ?? '').toUpperCase();
  const stage = (r.stage ?? '').toUpperCase();
  if (office !== 'US SENATE' || stage !== 'GEN' || Number(r.year) !== year) return;
  // Punctuation varies between files ("CYNTHIA M. LUMMIS" / "CYNTHIA M LUMMIS").
  const candidate = (r.candidate ?? '').toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim();
  if (NOT_A_CANDIDATE.test(candidate)) return;
  const state = fipsByAbbr.get(r.state_po ?? r.state_postal);
  if (!state) throw new Error(`senate ${year}: unknown state ${r.state_po ?? r.state_postal}`);
  const place = (r.county_name || r.jurisdiction_name || r.jurisdiction || '').toUpperCase();
  const code = Number(r.county_fips);
  let county = Number.isFinite(code) && code > 0 ? String(Math.round(code)).padStart(5, '0') : '';
  county = SENATE_RENAMES[county] ?? COUNTY_RENAMES[county] ?? county;
  // Kansas City reports separately under several made-up codes; it lies in Jackson County.
  if (state === '29' && place.startsWith('KANSAS CITY')) county = '29095';
  if (state === '33' && !county) county = NH_CITIES[place] ?? '';
  // Statewide pseudo-counties (e.g. Maine's 23000 for overseas ballots) and codes from another state.
  if (county.endsWith('000') || county.slice(0, 2) !== state) county = '';
  return {
    state,
    county,
    unit: `${county}|${r.jurisdiction_name ?? r.jurisdiction ?? ''}|${r.precinct ?? ''}`,
    mode: (r.mode ?? '').toUpperCase(),
    candidate,
    // 2016 has a single lowercase `party` column.
    party: partyOf(r.party_simplified ?? r.party, r.party_detailed ?? r.party),
    labeled: !!(r.party_detailed ?? r.party ?? '').trim(),
    special: /^true$/i.test(r.special),
    votes: Number(r.votes ?? r.candidatevotes),
  };
}

/**
 * Party per candidate in one race: a candidate on any Democratic (Republican) line is
 * Democratic (Republican), so fusion lines follow the candidate. Caucusing independents
 * replace the nominal Democrat.
 */
function candidateParties(rows: Row[], state: string, year: number): Map<string, Party> {
  const parties = new Map<string, Party>();
  for (const r of rows) if (r.party !== 'other' && parties.get(r.candidate) !== 'dem') parties.set(r.candidate, r.party);
  const caucus = CAUCUS_DEMOCRATS[`${abbrByFips.get(state)}-${year}`];
  const independent = caucus && rows.find(r => caucus.test(r.candidate))?.candidate;
  if (independent) {
    for (const [c, p] of parties) if (p === 'dem') parties.set(c, 'other');
    parties.set(independent, 'dem');
  }
  return parties;
}

/**
 * Parties for county returns: the statewide classification for every candidate it names
 * (so both levels agree), and the county file's own labels for spelling variants it doesn't.
 */
function countyParties(rows: Row[], race: { parties: Map<string, Party>; names: Set<string> }, state: string, year: number) {
  const parties = new Map(race.parties);
  for (const [c, p] of candidateParties(rows, state, year)) if (!race.names.has(c)) parties.set(c, p);
  return parties;
}

/** Groups rows by state and race (regular/special). */
function races(rows: Iterable<Row>) {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.state}:${r.special}`;
    let list = out.get(key);
    if (!list) out.set(key, (list = []));
    list.push(r);
  }
  return out;
}

const tally = (rows: Row[], parties: Map<string, Party>) => {
  const t = { dem: 0, rep: 0, total: 0 };
  for (const r of rows) {
    const p = parties.get(r.candidate) ?? 'other';
    if (p !== 'other') t[p] += r.votes;
    t.total += r.votes;
  }
  return t;
};

/**
 * Reads normalized rows. Some precincts list a TOTAL row alongside per-mode rows
 * (election day, absentee, …); only the TOTAL row is kept for those.
 */
async function readRows(path: string, year: number, entry?: string): Promise<Row[]> {
  const rows: Row[] = [];
  for await (const r of records(path, { entry })) {
    const row = normalize(r, year);
    if (row) rows.push(row);
  }
  const key = (r: Row) => `${r.state}|${r.special}|${r.unit}|${r.candidate}`;
  const totals = new Set(rows.filter(r => r.mode === 'TOTAL').map(key));
  return rows.filter(r => r.mode === 'TOTAL' || !totals.has(key(r)));
}

const geo = tableFromIPC(await readFile(join(OUT, 'geo/county.arrow')));
const countyIds = new Set(geo.getChild('id').toArray() as string[]);

const statewidePath = await cachedPath(STATEWIDE.file, STATEWIDE.url);
const statewideAll: Record<string, string>[] = [];
for await (const r of records(statewidePath)) statewideAll.push(r);

const entries = [];
for (const year of YEARS) {
  const src = SOURCES[year];
  const statewide = races(statewideAll.map(r => normalize(r, year)).filter((r): r is Row => !!r));
  const local = races(await readRows(await cachedPath(src.file, src.url), year, src.entry));

  // Choose each state's race from the certified statewide totals. Party labels missing
  // there (e.g. WY 2020) are filled in from the county returns.
  const chosen = new Map<string, { special: boolean; parties: Map<string, Party>; dem: number; rep: number; total: number }>();
  const omitted: string[] = [];
  for (const s of STATES) {
    const options = [false, true]
      .map(special => statewide.get(`${s.fips}:${special}`))
      .filter((rows): rows is Row[] => !!rows)
      .map(rows => {
        const parties = candidateParties(rows, s.fips, year);
        const unlabeled = new Set(rows.filter(r => !r.labeled).map(r => r.candidate));
        for (const [c, p] of candidateParties(local.get(`${s.fips}:${rows[0].special}`) ?? [], s.fips, year)) if (unlabeled.has(c) && !parties.has(c)) parties.set(c, p);
        return { special: rows[0].special, parties, rows, names: new Set(rows.map(r => r.candidate)) };
      });
    if (!options.length) continue;
    const ok = options.map(o => ({ ...o, ...tally(o.rows, o.parties) })).find(o => o.dem > 0 && o.rep > 0);
    if (!ok) { omitted.push(s.abbr); continue; }
    chosen.set(s.fips, ok);
  }

  // County level from precinct/county returns, validated against the statewide totals.
  const countyRows: { id: string; dem: number; rep: number; total: number }[] = [];
  const stateOnly: string[] = [];
  for (const [state, race] of chosen) {
    const abbr = abbrByFips.get(state)!;
    const rows = local.get(`${state}:${race.special}`);
    const reason = STATE_ONLY[state] ?? (() => {
      if (!rows) return 'no county returns';
      if (rows.some(r => !Number.isFinite(r.votes))) return 'county returns have missing vote counts';
      const unknown = [...new Set(rows.filter(r => r.county && !countyIds.has(r.county)).map(r => r.county))];
      if (unknown.length) return `county units don't match the current geography (${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? ', …' : ''})`;
      // Use the statewide race's candidate parties, falling back to the local rows' own labels for name variants.
      const parties = countyParties(rows, race, state, year);
      // Only votes assigned to a county: statewide-only rows must not mask missing counties.
      const sum = tally(rows.filter(r => r.county), parties);
      for (const p of ['dem', 'rep'] as const) {
        const off = sum[p] / race[p] - 1;
        if (Math.abs(off) > 0.01) return `county ${p} sum is ${(off * 100).toFixed(1)}% off the statewide total`;
      }
    })();
    if (reason) { stateOnly.push(`${abbr}: ${reason}`); continue; }
    const parties = countyParties(rows!, race, state, year);
    const byCounty = new Map<string, Row[]>();
    for (const r of rows!) {
      if (!r.county) continue; // statewide-only rows count toward the state total only
      let list = byCounty.get(r.county);
      if (!list) byCounty.set(r.county, (list = []));
      list.push(r);
    }
    for (const [id, list] of byCounty) countyRows.push({ id, ...tally(list, parties) });
  }
  countyRows.sort((a, b) => (a.id < b.id ? -1 : 1));
  const stateRows = [...chosen].map(([id, r]) => ({ id, dem: r.dem, rep: r.rep, total: r.total }));

  const base = `results/senate-${year}`;
  await write(`${base}-state.arrow`, resultsTable(stateRows));
  await write(`${base}-county.arrow`, resultsTable(countyRows));

  const specials = [...chosen].filter(([, r]) => r.special).map(([s]) => abbrByFips.get(s));
  const notes = [
    `${stateRows.length} states with a qualifying race; others have no results`,
    ...(omitted.length ? [`Omitted (no Democrat-vs-Republican contest): ${omitted.join(', ')}`] : []),
    ...(specials.length ? [`Special election used: ${specials.join(', ')}`] : []),
    ...stateOnly.map(n => `State total only — ${n}`),
  ];
  entries.push({
    office: 'senate',
    year,
    parties: { dem: 'Democratic', rep: 'Republican' },
    source: src.doi,
    levels: {
      state: { table: `${base}-state.arrow`, notes: [`Certified statewide totals: ${STATEWIDE.doi}`] },
      county: { table: `${base}-county.arrow`, notes },
    },
  });

  console.log(`senate ${year}: ${stateRows.length} states, ${countyRows.length} counties${omitted.length ? `; omitted ${omitted.join(' ')}` : ''}${specials.length ? `; specials ${specials.join(' ')}` : ''}`);
  for (const n of stateOnly) console.log(`  state only — ${n}`);
  if (process.env.VERBOSE) {
    for (const [s, r] of chosen) {
      const names = (p: Party) => [...r.parties].filter(([, q]) => q === p).map(([c]) => c).join(' / ');
      const m = ((r.dem - r.rep) / r.total) * 100;
      console.log(`  ${abbrByFips.get(s)} ${m >= 0 ? 'D' : 'R'}+${Math.abs(m).toFixed(1)}  D: ${names('dem')}  R: ${names('rep')}`);
    }
  }
}

await updateManifest('senate', entries);
