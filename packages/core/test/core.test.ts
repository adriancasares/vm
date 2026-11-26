import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Dataset, Geography, ResultSet, project, type Scenario } from '../src/index.ts';
import { fsSource } from '../src/node.ts';

const DATA = join(import.meta.dirname, '..', '..', '..', 'data');
const PRES_2024 = { office: 'president', year: 2024 };

describe('2024 presidential data', () => {
  let ds: Dataset;
  let county: ResultSet;
  let state: ResultSet;

  beforeAll(async () => {
    ds = await Dataset.open(fsSource(DATA));
    county = await ds.results(PRES_2024);
    state = await ds.results(PRES_2024, 'state');
  });

  it('defaults to the finest level', () => {
    expect(county.level).toBe('county');
    expect(county.geography.parent?.level).toBe('state');
  });

  it('reproduces the actual electoral vote result', () => {
    const ev = state.electoralVotes();
    expect(ev.rep).toBe(312);
    expect(ev.dem).toBe(226);
    for (const s of ['AZ', 'GA', 'MI', 'NV', 'NC', 'PA', 'WI']) {
      expect(state.get(s)!.rep).toBeGreaterThan(state.get(s)!.dem);
    }
  });

  it('finds the tipping-point state', () => {
    const tp = county.tippingPoint()!;
    expect(tp.name).toBe('Pennsylvania');
    expect(tp.party).toBe('rep');
    expect(tp.ev).toBe(19);
  });

  it('county results aggregate to the state file', () => {
    const agg = county.aggregate('state');
    expect(agg.geography).toBe(state.geography);
    expect(Array.from(agg.total)).toEqual(Array.from(state.total));
    expect(Array.from(agg.dem)).toEqual(Array.from(state.dem));
  });

  it('national totals are within 0.1% of the certified count', () => {
    const t = state.totals();
    expect(Math.abs(t.rep / 77_302_580 - 1)).toBeLessThan(0.001);
    expect(Math.abs(t.dem / 75_017_613 - 1)).toBeLessThan(0.001);
  });

  it('looks up units by FIPS or postal code', () => {
    expect(county.get('42101')!.name).toBe('Philadelphia County');
    expect(state.get('pa')).toEqual(state.get('42'));
    expect(county.get('02-HD01')).toBeDefined();
    expect(county.get('11001')!.name).toBe('District of Columbia');
  });

  it('a 2-point uniform swing flips Michigan, Pennsylvania, and Wisconsin', async () => {
    const scenario: Scenario = { base: PRES_2024, swings: [{ type: 'uniform', margin: 2 }] };
    const ev = (await ds.run(scenario)).electoralVotes();
    const winner = (abbr: string) => ev.winners[state.geography.attrs.abbr.indexOf(abbr as never)];
    expect(winner('MI')).toBe('dem');
    expect(winner('WI')).toBe('dem');
    expect(winner('PA')).toBe('dem');
    expect(winner('GA')).toBe('rep');
    expect(ev.dem).toBe(226 + 15 + 10 + 19);
  });

  it('running at county or state level gives the same state result for uniform swings', async () => {
    const scenario: Scenario = { base: PRES_2024, swings: [{ type: 'uniform', margin: -3 }] };
    const viaCounty = (await ds.run(scenario)).aggregate('state');
    const viaState = await ds.run(scenario, { level: 'state' });
    // Equal except where a county's swing was clamped at 0% or 100%.
    const diffs = viaCounty.margin.map((m, i) => Math.abs(m - viaState.margin[i]));
    expect(Math.max(...diffs)).toBeLessThan(1e-3);
  });

  it('does not mutate the base result', async () => {
    const before = county.dem.slice();
    await ds.run({ base: PRES_2024, swings: [{ type: 'uniform', margin: 10 }] });
    expect(county.dem).toEqual(before);
  });
});

describe('2020 → 2024 comparison', () => {
  let ds: Dataset;
  const PRES_2020 = { office: 'president', year: 2020 };

  beforeAll(async () => {
    ds = await Dataset.open(fsSource(DATA));
  });

  it('finds the previous election', () => {
    expect(ds.previous(PRES_2024)).toEqual(PRES_2020);
    expect(ds.previous(PRES_2020)).toEqual({ office: 'president', year: 2016 });
    expect(ds.previous({ office: 'president', year: 2008 })).toBeUndefined();
  });

  it('reproduces the 2020 electoral vote result', async () => {
    const ev = (await ds.results(PRES_2020, 'state')).electoralVotes();
    expect([ev.dem, ev.rep]).toEqual([306, 232]);
  });

  it('marks units with changed boundaries as missing', async () => {
    const c2020 = await ds.results(PRES_2020);
    const geo = c2020.geography;
    expect(c2020.has(geo.indexOf('02-HD01'))).toBe(false);
    expect(c2020.has(geo.indexOf('09110'))).toBe(false);
    expect(Number.isNaN(c2020.margin[geo.indexOf('09110')])).toBe(true);
    expect(c2020.has(geo.indexOf('42101'))).toBe(true);
    // Aggregating incomplete states marks them missing rather than undercounting.
    const agg = c2020.aggregate('state');
    expect(agg.get('CT')!.margin).toBeNaN();
    expect(agg.get('PA')!.margin).toBeCloseTo((await ds.results(PRES_2020, 'state')).get('PA')!.margin);
  });

  it('finds state and county flips', async () => {
    const [s20, s24] = await Promise.all([ds.results(PRES_2020, 'state'), ds.results(PRES_2024, 'state')]);
    const flips = s24.flipsFrom(s20);
    const flipped = s24.geography.attrs.abbr.filter((_, i) => flips[i] !== 0);
    expect(flipped).toEqual(['AZ', 'GA', 'MI', 'NV', 'PA', 'WI']);
    expect(flipped.every(a => flips[s24.geography.attrs.abbr.indexOf(a as never)] === -1)).toBe(true);

    const [c20, c24] = await Promise.all([ds.results(PRES_2020), ds.results(PRES_2024)]);
    const cf = c24.flipsFrom(c20);
    expect(cf[c24.geography.indexOf('12086')]).toBe(-1); // Miami-Dade
    expect(cf[c24.geography.indexOf('09110')]).toBe(0); // no 2020 comparison
  });
});

describe('2008–2016 presidential data', () => {
  let ds: Dataset;
  const pres = (year: number) => ({ office: 'president', year });

  beforeAll(async () => {
    ds = await Dataset.open(fsSource(DATA));
  });

  // Statewide winner-take-all: NE-2 (Obama, 2008) and ME-2 (Trump, 2016) go to the statewide winner.
  it.each([
    [2008, 364, 174],
    [2012, 332, 206],
    [2016, 233, 305],
  ])('reproduces the %i electoral vote result', async (year, dem, rep) => {
    const ev = (await ds.results(pres(year), 'state')).electoralVotes();
    expect([ev.dem, ev.rep]).toEqual([dem, rep]);
  });

  it('uses the 2000 apportionment for 2008', async () => {
    const s = await ds.results(pres(2008), 'state');
    expect(s.meta.apportionment).toBe(2000);
    expect(s.geography.attrs.ev_2000[s.geography.indexOf('48')]).toBe(34);
  });

  it('includes New York fusion-line votes in 2012', async () => {
    const ny = (await ds.results(pres(2012), 'state')).get('NY')!;
    expect(Math.abs(ny.dem / 4_485_741 - 1)).toBeLessThan(0.001);
    expect(Math.abs(ny.rep / 2_490_431 - 1)).toBeLessThan(0.001);
  });

  it('maps renamed and merged counties onto the current geography', async () => {
    const c = await ds.results(pres(2008));
    expect(c.get('46102')!.total).toBeGreaterThan(0); // Shannon → Oglala Lakota, SD
    expect(c.get('29095')!.total).toBeGreaterThan(300_000); // Jackson County, MO incl. Kansas City
    expect(c.has(c.geography.indexOf('09110'))).toBe(false);
  });

  it('compares any two elections on the shared county geography', async () => {
    const [c08, c24] = await Promise.all([ds.results(pres(2008)), ds.results(pres(2024))]);
    const shift = c24.marginShift(c08);
    expect(shift[c24.geography.indexOf('54047')]).toBeLessThan(-0.4); // McDowell, WV
    expect(c24.flipsFrom(c08)[c24.geography.indexOf('39099')]).toBe(-1); // Mahoning, OH
  });
});

describe('senate data', () => {
  let ds: Dataset;
  const senate = (year: number) => ({ office: 'senate', year });

  beforeAll(async () => {
    ds = await Dataset.open(fsSource(DATA));
  });

  it('lists senate elections 2016–2024', () => {
    const years = ds.elections().filter(e => e.office === 'senate').map(e => e.year);
    expect(years).toEqual([2024, 2022, 2020, 2018, 2016]);
    expect(ds.previous(senate(2024))).toEqual(senate(2022));
  });

  it('has results only where a race was held', async () => {
    const s = await ds.results(senate(2024), 'state');
    expect(s.get('GA')!.margin).toBeNaN();
    expect(s.get('PA')!.margin).toBeLessThan(0);
    expect(s.get('PA')!.margin).toBeGreaterThan(-0.005);
    expect(s.get('AZ')!.margin).toBeCloseTo(0.024, 2);
    // Nebraska's regular race had no Democrat, so the special (Ricketts–Love) is used.
    expect(s.get('NE')!.margin).toBeCloseTo(-0.252, 2);
    // Independents who caucus with Democrats count as Democratic.
    expect(s.get('VT')!.margin).toBeGreaterThan(0.3);
  });

  it('compares senate with president on the shared geographies', async () => {
    const [pres, sen] = await Promise.all([ds.results(PRES_2024, 'state'), ds.results(senate(2024), 'state')]);
    const flips = sen.flipsFrom(pres);
    const abbr = sen.geography.attrs.abbr;
    expect(abbr.filter((_, i) => flips[i] === 1)).toEqual(['AZ', 'MI', 'NV', 'WI']);
    expect(abbr.filter((_, i) => flips[i] === -1)).toEqual([]);

    const [pc, sc] = await Promise.all([ds.results(PRES_2024), ds.results(senate(2024))]);
    const maricopa = sc.geography.indexOf('04013');
    expect(sc.has(maricopa)).toBe(true);
    expect(sc.marginShift(pc)[maricopa]).toBeGreaterThan(0); // Gallego ran ahead of Harris
    expect(sc.has(sc.geography.indexOf('13121'))).toBe(false); // Fulton, GA: no 2024 race
  });
});

describe('swing model', () => {
  const states = new Geography({
    level: 'state',
    ids: ['01', '02'],
    names: ['A', 'B'],
    attrs: { abbr: ['AA', 'BB'], ev: new Int32Array([3, 5]) },
  });
  const counties = new Geography({
    level: 'county',
    ids: ['01001', '01002', '02001'],
    names: ['a1', 'a2', 'b1'],
    parent: states,
    parentIds: ['01', '01', '02'],
  });
  const base = new ResultSet(
    counties,
    {
      dem: Float64Array.from([40, 10, 50]),
      rep: Float64Array.from([50, 85, 40]),
      other: Float64Array.from([10, 5, 10]),
      total: Float64Array.from([100, 100, 100]),
    },
    { election: { office: 'test', year: 2000 }, kind: 'observed' },
  );
  const run = (swings: Scenario['swings']) => project(base, { base: base.meta.election, swings });

  it('uniform swing shifts margin by the given points and keeps totals', () => {
    const r = run([{ type: 'uniform', margin: 4 }]);
    expect(r.margin[0]).toBeCloseTo(base.margin[0] + 0.04);
    expect(Array.from(r.total)).toEqual(Array.from(base.total));
    expect(r.meta.kind).toBe('projected');
  });

  it('uniform swing clamps at zero votes', () => {
    const r = run([{ type: 'uniform', margin: 120 }]);
    expect(r.rep[1]).toBeCloseTo(25);
    expect(r.rep[0]).toBe(0);
    expect(r.dem[0]).toBe(90);
  });

  it('scopes swings to states by postal code or FIPS', () => {
    const r = run([{ type: 'uniform', margin: 10, states: ['BB'] }]);
    expect(r.dem[0]).toBe(40);
    expect(r.dem[2]).toBe(55);
    expect(run([{ type: 'uniform', margin: 10, states: ['02'] }]).dem[2]).toBe(55);
    expect(() => run([{ type: 'uniform', margin: 1, states: ['ZZ'] }])).toThrow(/unknown state/);
  });

  it('turnout swing scales party votes and recomputes totals', () => {
    const r = run([{ type: 'turnout', dem: -10, rep: 10 }]);
    expect(r.dem[0]).toBeCloseTo(36);
    expect(r.rep[0]).toBeCloseTo(55);
    expect(r.total[0]).toBeCloseTo(101);
  });

  it('aggregates and allocates electoral votes', () => {
    const s = base.aggregate('state');
    expect(Array.from(s.total)).toEqual([200, 100]);
    expect(s.electoralVotes()).toEqual({ dem: 5, rep: 3, tie: 0, winners: ['rep', 'dem'] });
  });

  it('rejects aggregating to a non-ancestor level', () => {
    expect(() => base.aggregate('nation')).toThrow();
  });
});
