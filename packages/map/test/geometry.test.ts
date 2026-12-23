import { stateSnapshot } from '../src/progressive/snapshot.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeometryCache } from '../src/geometry/cache.ts';
import { decodeGeometry } from '../src/geometry/decode.ts';
import { createShapeSource, DEFAULT_SHAPE_FILES } from '../src/geometry/source.ts';
import { boundsOf, fitBounds } from '../src/camera.ts';
import { stateFips } from '../src/ids.ts';
import { toy } from './fixtures/toy.ts';

const points = (lines: number[][][]) => new Set(lines.flat().map(p => p.join(',')));

describe('decodeGeometry', () => {
  const g = decodeGeometry({ topology: toy, object: 'units', level: 'county' });

  it('keeps file order and reads ids, names and states', () => {
    expect(g.ids).toEqual(['01001', '01003', '13001']);
    expect(g.names).toEqual(['A', 'B', 'C']);
    // C has no `state` property: falls back to the id prefix.
    expect(g.states).toEqual(['01', '01', '13']);
  });

  it('triangulates every polygon part and maps parts to features', () => {
    expect(Array.from(g.polygonFeature)).toEqual([0, 1, 2, 2]);
    expect(g.startIndices.length).toBe(5);
    expect(g.startIndices[4]).toBe(g.positions.length / 2);
    // Two triangles per quad.
    expect(g.triangles.length).toBe(4 * 2 * 3);
    expect(Math.max(...g.triangles)).toBeLessThan(g.positions.length / 2);
    expect(Array.from(g.triangleStarts)).toEqual([0, 6, 12, 18, 24]);
    // One ring per part here; the end offset closes the last one.
    expect(Array.from(g.ringStarts)).toEqual(Array.from(g.startIndices));
  });

  it('computes bounds and anchors from the largest part', () => {
    expect(g.bounds).toEqual([0, 0, 5.5, 1]);
    expect(g.stateBounds['01']).toEqual([0, 0, 2, 1]);
    expect(Array.from(g.featureBounds.subarray(8, 12))).toEqual([2, 0, 5.5, 1]);
    expect(Array.from(g.anchors.subarray(4, 6))).toEqual([2.5, 0.5]);
  });

  it('splits borders into same-state, cross-state and outline', () => {
    expect(Object.keys(g.innerBorders)).toEqual(['01']);
    expect(points(g.innerBorders['01'])).toEqual(new Set(['1,1', '1,0']));
    expect(points(g.stateBorders)).toEqual(new Set(['2,0', '2,1']));
    expect(points(g.outline)).toContain('5.5,0.5');
    expect(points(g.outline)).not.toContain('1,0.5');
    expect(g.bytes).toBeGreaterThan(0);
  });

  it('decodes a real state detail file', () => {
    const ri = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'county-44.topojson'), 'utf8'));
    const d = decodeGeometry({ topology: ri, object: 'counties', level: 'county' });
    expect(d.ids.sort()).toEqual(['44001', '44003', '44005', '44007', '44009']);
    expect(new Set(d.states)).toEqual(new Set(['44']));
    expect(d.stateBorders).toEqual([]);
    expect(d.innerBorders['44'].length).toBeGreaterThan(0);
  });

  it('keeps New York Harbor channels without adding inland lakes to focused maps', () => {
    const water = (state: string) => {
      const path = join(import.meta.dirname, '../../../apps/components/public/geo/water/state', state + '.topojson');
      return decodeGeometry({ topology: JSON.parse(readFileSync(path, 'utf8')), object: 'water', level: 'water' });
    };
    // Minnesota has many lakes, including bays classified like coastal water.
    expect(water('27').positions).toHaveLength(0);

    const ny = water('36');
    expect(ny.triangles.length).toBeGreaterThan(0);
    // Projected meters near midtown Manhattan, between the Hudson and East River.
    const spans = (x: number, y: number) => ny.states.some((_, i) => {
      const [west, south, east, north] = ny.featureBounds.subarray(4 * i, 4 * i + 4);
      return west < x && east > x && south < y && north > y;
    });
    expect(spans(1_825_600, 580_000)).toBe(true);
    expect(spans(1_830_200, 580_000)).toBe(true);
    expect(ny.bounds[3]).toBeLessThan(700_000); // South of the Finger Lakes.
  });

  it('rejects a missing object', () => {
    expect(() => decodeGeometry({ topology: toy, object: 'nope', level: 'state' })).toThrow(/"nope"/);
  });
});

describe('GeometryCache', () => {
  const item = (bytes: number) => ({ bytes });

  it('dedupes in-flight loads', async () => {
    const cache = new GeometryCache(100);
    const loader = vi.fn(async () => item(1));
    const [a, b] = await Promise.all([cache.load('x', loader), cache.load('x', loader)]);
    expect(a).toBe(b);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('evicts least recently used, skipping retained keys', async () => {
    const cache = new GeometryCache(10);
    await cache.load('a', async () => item(6));
    const release = cache.retain('a');
    await cache.load('b', async () => item(6));
    expect(cache.peek('a')).toBeDefined();
    expect(cache.peek('b')).toBeUndefined();
    release();
    await cache.load('c', async () => item(6));
    expect(cache.peek('a')).toBeUndefined();
    expect(cache.peek('c')).toBeDefined();
  });

  it('counts retains from several maps', async () => {
    const cache = new GeometryCache(5);
    const r1 = cache.retain('a'), r2 = cache.retain('a');
    await cache.load('a', async () => item(6));
    r1();
    r1(); // releasing twice is a no-op
    expect(cache.peek('a')).toBeDefined();
    r2();
    expect(cache.peek('a')).toBeUndefined();
  });

  it('does not cache failures', async () => {
    const cache = new GeometryCache(100);
    await expect(cache.load('x', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(cache.load('x', async () => item(1))).resolves.toEqual(item(1));
  });
});

describe('createShapeSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch() {
    const national = { ...toy, objects: { counties: toy.objects.units, states: toy.objects.units, cds: toy.objects.units } };
    const fetch = vi.fn(async (url: string) => ({
      ok: !url.includes('/99.'),
      status: 404,
      json: async () => (url.includes('/state/') ? { ...toy, objects: { counties: toy.objects.units, cds: toy.objects.units } } : national),
    }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  it('resolves national and per-state files, accepting postal codes', async () => {
    const fetch = stubFetch();
    const source = createShapeSource({ baseUrl: 'https://cdn.test/v1/', worker: false });
    await source.load('county', 'tx');
    expect(fetch).toHaveBeenLastCalledWith('https://cdn.test/v1/geo/shapes/state/48.topojson');
    expect(source.peek('county', '48')).toBeDefined();
    // Districts share each state's file with counties, so it is fetched once.
    await source.load('cd', 'TX');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(source.peek('cd', '48')).toBeDefined();
    // state has no detail files: a state request reads the national one.
    await source.load('state', 'TX');
    expect(fetch).toHaveBeenLastCalledWith('https://cdn.test/v1/geo/shapes/national.topojson');
    expect(source.peek('state')).toBe(source.peek('state', 'CA'));
  });

  it('parses a file shared by two levels once', async () => {
    const fetch = stubFetch();
    const source = createShapeSource({ baseUrl: 'https://cdn.test/', worker: false });
    const [state, county] = await Promise.all([source.load('state'), source.load('county')]);
    expect(state.level).toBe('state');
    expect(county.level).toBe('county');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('loads water per state only', async () => {
    const fetch = stubFetch();
    const source = createShapeSource({ baseUrl: 'https://cdn.test/', worker: false });
    expect(source.hasDetail('water')).toBe(true);
    await source.load('water', 'NY').catch(() => {});
    expect(fetch).toHaveBeenLastCalledWith('https://cdn.test/geo/water/state/36.topojson');
    expect(() => source.peek('water')).toThrow(/No "water" shapes/);
    const { water: _, ...detail } = DEFAULT_SHAPE_FILES.detail;
    const without = createShapeSource({ baseUrl: 'https://cdn.test/', worker: false, files: { ...DEFAULT_SHAPE_FILES, detail } });
    expect(without.hasDetail('water')).toBe(false);
  });

  it('surfaces load errors and unknown states', async () => {
    stubFetch();
    const source = createShapeSource({ baseUrl: 'https://cdn.test/', worker: false, files: {
      national: { state: { file: 'n.json', object: 'states' }, county: { file: 'n.json', object: 'counties' }, cd: { file: 'cd/99.json', object: 'cds' } },
      detail: {},
    } });
    await expect(source.load('cd')).rejects.toThrow('(404)');
    expect(() => source.peek('county', 'ZZ')).toThrow(/Unknown state/);
  });
});

describe('camera and ids', () => {
  it('fits bounds and unions feature bounds', () => {
    const g = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
    expect(boundsOf(g, ['01001', '01003'])).toEqual([0, 0, 2, 1]);
    expect(boundsOf(g, ['nope'])).toBeUndefined();
    const { target, zoom } = fitBounds([0, 0, 100, 50], 236, 136, 18);
    expect(target).toEqual([50, 25, 0]);
    expect(2 ** zoom).toBeCloseTo(2);
  });

  it('normalizes state ids', () => {
    expect(stateFips('TX')).toBe('48');
    expect(stateFips('48')).toBe('48');
    expect(stateFips('dc')).toBe('11');
    expect(stateFips('99')).toBeUndefined();
  });
});

it('publishes one zoomable SVG path per state, preserving multipart shapes', () => {
  const topology = JSON.parse(readFileSync(join(import.meta.dirname, '../../../apps/components/public/geo/shapes/national.topojson'), 'utf8'));
  const snapshot = stateSnapshot(topology);
  expect(snapshot.paths.map(p => p.id)).toEqual(topology.objects.states.geometries.map((g: { id: string }) => g.id));
  expect(snapshot.paths).toHaveLength(51);
  expect(snapshot.viewBox).toMatch(/^0 0 10000 \d+$/);
  for (const { d, viewBox } of snapshot.paths) {
    expect(d).toMatch(/^M[\d lMZ-]+Z$/);
    expect(viewBox.split(' ').slice(2).every(n => Number(n) > 0)).toBe(true);
  }
  expect(snapshot.paths.find(p => p.id === '15')!.d.match(/M/g)!.length).toBeGreaterThan(1);
});
