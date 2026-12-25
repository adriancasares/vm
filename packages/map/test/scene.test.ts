import { describe, expect, it, vi } from 'vitest';
import { marginBand, marginColor } from '../src/color.ts';
import { decodeGeometry } from '../src/geometry/decode.ts';
import type { Geometry, Level, ShapeKind } from '../src/geometry/types.ts';
import { partisan, type RGBA } from '../src/palette.ts';
import { compileBorders, compileFills, compileWater, planRequests, SceneCache, type SceneInput } from '../src/scene/compile.ts';
import { featureRings, subsetMesh } from '../src/scene/mesh.ts';
import type { FillRegistration, Order, Scope } from '../src/scene/registry.ts';
import { canonicalId, normalizeValues, sameValues } from '../src/values.ts';
import { toy } from './fixtures/toy.ts';

// A | B in state 01, C (two parts) in state 13.
const g = decodeGeometry({ topology: toy, object: 'units', level: 'county' });

const RED: RGBA = [255, 0, 0, 255], BLUE: RGBA = [0, 0, 255, 255], GRAY: RGBA = [9, 9, 9, 255], WHITE: RGBA = [255, 255, 255, 255];
const region = (level: Level, ...ids: string[]): Scope => [{ level, ids: new Set(ids) }];
let key = 0;
const fill = (order: Order, color: RGBA, extra: Partial<FillRegistration> = {}): FillRegistration => ({
  kind: 'fill', key: `f${key++}`, scope: [], order, level: 'county', paint: () => color, patternBackground: GRAY, ...extra,
});
const input = (regs: SceneInput['regs'], extra: Partial<SceneInput> = {}): SceneInput => ({
  id: 'm', regs, base: 'county', dimOthers: true, failed: new Set(),
  shapes: { hasDetail: () => false, peek: level => (level === 'county' ? g : undefined) },
  ...extra,
});
/** Color of each polygon in a layer. */
const colors = (c: Uint8Array) => Array.from({ length: c.length / 4 }, (_, i) => Array.from(c.subarray(i * 4, i * 4 + 4)));

describe('values', () => {
  it('canonicalizes ids per level', () => {
    expect(canonicalId('state', 'tx')).toBe('48');
    expect(canonicalId('state', '48')).toBe('48');
    expect(canonicalId('cd', 'TX-07')).toBe('4807');
    expect(canonicalId('cd', 'ak-al')).toBe('0200');
    expect(canonicalId('cd', '4807')).toBe('4807');
    expect(canonicalId('county', '1001')).toBe('01001');
  });

  it('normalizes every form to the geometry order', () => {
    const expected = [0.1, NaN, -0.2];
    expect(Array.from(normalizeValues({ '01001': 0.1, '13001': -0.2, '99999': 1 }, g))).toEqual(expected.map(Math.fround));
    expect(Array.from(normalizeValues(new Map([['1001', 0.1], ['13001', -0.2]]), g))).toEqual(expected.map(Math.fround));
    expect(Array.from(normalizeValues(id => (id === '01003' ? null : id === '01001' ? 0.1 : -0.2), g))).toEqual(expected.map(Math.fround));
    expect(Array.from(normalizeValues(new Float32Array(expected), g))).toEqual(expected.map(Math.fround));
  });

  it('caches by identity and maps national-order arrays onto detail files', () => {
    const values = [1, 2, 3];
    expect(normalizeValues(values, g)).toBe(normalizeValues(values, g));
    const detail = { ...g, ids: ['13001'] } as Geometry;
    expect(Array.from(normalizeValues(values, detail, g))).toEqual([3]);
  });

  it('warns and draws nothing for misaligned arrays', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(Array.from(normalizeValues([1, 2], g)).every(Number.isNaN)).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('compares contents', () => {
    expect(sameValues([1, NaN], new Float32Array([1, NaN]))).toBe(true);
    expect(sameValues({ a: 1 }, { a: 1 })).toBe(true);
    expect(sameValues({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValues(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(true);
    const f = () => 1;
    expect(sameValues(f, () => 1)).toBe(false);
  });
});

describe('margin rule', () => {
  it('bands by cutoffs', () => {
    expect([0, 0.004, -0.02, 0.07, -0.3].map(m => marginBand(m))).toEqual(['neutral', 'tilt', 'lean', 'likely', 'solid']);
    expect(marginBand(0.02, [0.03, 0.06, 0.1])).toBe('tilt');
  });

  it('picks hue by sign', () => {
    const color = marginColor({ palette: partisan });
    expect(color(0.3).slice(0, 3)).toEqual(partisan.band('dem', 'solid'));
    expect(color(-0.03).slice(0, 3)).toEqual(partisan.band('rep', 'lean'));
    expect(color(0).slice(0, 3)).toEqual(partisan.neutral);
    expect(color(NaN).slice(0, 3)).toEqual(partisan.missing);
  });
});

describe('compileFills', () => {
  it('lets the most specific scope win, in one layer per file', () => {
    const layers = compileFills(input([fill([0], RED), fill([1], BLUE, { scope: region('state', '13') })]), new SceneCache());
    expect(layers.map(l => l.id)).toEqual(['m-fill-county-national']);
    expect(colors(layers[0].colors)).toEqual([RED, RED, BLUE, BLUE]);
  });

  it('paints later siblings over earlier ones at the same scope', () => {
    const [layer] = compileFills(input([fill([0], RED), fill([1], BLUE)]), new SceneCache());
    expect(colors(layer.colors)).toEqual([BLUE, BLUE, BLUE, BLUE]);
  });

  it('draws region-only fills as a subset', () => {
    const [layer] = compileFills(input([fill([0], BLUE, { scope: region('county', '01003') })]), new SceneCache());
    expect(Array.from(layer.mesh.parts)).toEqual([1]);
    expect(colors(layer.colors)).toEqual([BLUE]);
  });

  it('moves hatched units to their own layer and hides them below', () => {
    const layers = compileFills(input([fill([0], RED), fill([1], BLUE, { scope: region('state', '13'), pattern: 'hatch' })]), new SceneCache());
    expect(layers.map(l => l.id)).toEqual(['m-fill-county-national', 'm-fill-county-national-hatch']);
    expect(colors(layers[0].colors)).toEqual([RED, RED, [0, 0, 0, 0], [0, 0, 0, 0]]);
    expect(colors(layers[1].colors)).toEqual([BLUE, BLUE]);
    expect(colors(layers[1].backgrounds!)).toEqual([GRAY, GRAY]);
  });

  it('dims units outside the focus', () => {
    const [layer] = compileFills(input([fill([0], RED)], { focus: new Set(['13']) }), new SceneCache());
    expect(colors(layer.colors).map(c => c[3])).toEqual([71, 71, 255, 255]);
  });

  it('keeps buffers when nothing changed', () => {
    const cache = new SceneCache();
    const regs = [fill([0], RED)];
    const a = compileFills(input(regs), cache)[0].colors;
    expect(compileFills(input(regs), cache)[0].colors).toBe(a);
    expect(compileFills(input([fill([0], RED)]), cache)[0].colors).not.toBe(a);
  });

  it('draws the focused state from its detail file over the national one', () => {
    const detail = { ...g } as Geometry;
    const shapes = { hasDetail: () => true, peek: (_: Level, s?: string) => (s === '13' ? detail : s ? undefined : g) };
    const layers = compileFills(input([fill([0], RED)], { focus: new Set(['13']), shapes, dimOthers: false }), new SceneCache());
    expect(layers.map(l => l.id)).toEqual(['m-fill-county-national', 'm-fill-county-13']);
    expect(colors(layers[0].colors).map(c => c[3])).toEqual([255, 255, 0, 0]);
  });
});

describe('planRequests', () => {
  const shapes = { hasDetail: (l: Level) => l === 'county', peek: () => undefined };
  const keys = (regs: SceneInput['regs'], extra: Partial<SceneInput> = {}) =>
    planRequests({ regs, base: 'state', shapes, failed: new Set(), ...extra }).map(r => r.key);

  it('loads national shapes, plus the focused state detail', () => {
    expect(keys([fill([0], RED)])).toEqual(['state', 'county']);
    expect(keys([fill([0], RED)], { focus: new Set(['48']) })).toEqual(['state', 'county', 'county/48']);
    // A metro view loads detail for every state it overlaps.
    expect(keys([fill([0], RED)], { focus: new Set(['34', '36']) })).toEqual(['state', 'county', 'county/34', 'county/36']);
  });

  it('loads only detail for region-scoped fills, falling back when it fails', () => {
    const regs = [fill([0], RED, { scope: region('state', '48') })];
    expect(keys(regs)).toEqual(['state', 'county/48']);
    expect(keys(regs, { failed: new Set(['county/48']) })).toEqual(['state', 'county/48', 'county']);
  });

  it('uses national shapes for levels without detail', () => {
    expect(keys([fill([0], RED, { level: 'cd', scope: region('state', '23') })])).toEqual(['state', 'cd']);
  });

  it('loads water only when asked for, present and zoomed to a state or metro', () => {
    const withWater = { hasDetail: (k: ShapeKind) => k === 'water', peek: () => undefined };
    const water = (extra: Partial<SceneInput> & Pick<SceneInput, 'shapes'>) => planRequests({ regs: [], base: 'state', failed: new Set(), ...extra }).map(r => r.key);
    const metro = new Set(['34', '36']);
    expect(water({ shapes: withWater, focus: metro })).toEqual(['state']);
    expect(water({ shapes, water: WHITE, focus: metro })).toEqual(['state']);
    expect(water({ shapes: withWater, water: WHITE })).toEqual(['state']);
    expect(water({ shapes: withWater, water: WHITE, focus: metro })).toEqual(['state', 'water/34', 'water/36']);
  });
});

describe('compileWater', () => {
  // The toy file stands in for state 13's water; 01's isn't loaded yet.
  const shapes = { hasDetail: () => true, peek: (k: ShapeKind, s?: string) => (k !== 'water' ? g : s === '13' ? g : undefined) };

  it('draws loaded water for each focused state in the background color, none nationally', () => {
    expect(compileWater(input([], { shapes, water: WHITE }), new SceneCache())).toEqual([]);
    expect(compileWater(input([], { shapes, focus: new Set(['13']) }), new SceneCache())).toEqual([]);
    const layers = compileWater(input([], { shapes, water: WHITE, focus: new Set(['01', '13']) }), new SceneCache());
    expect(layers.map(l => l.id)).toEqual(['m-water-13']);
    expect(colors(layers[0].colors).every(c => c.join() === WHITE.join())).toBe(true);
  });

  it('draws nothing without water shapes', () => {
    expect(compileWater(input([], { water: WHITE, focus: new Set(['13']) }), new SceneCache())).toEqual([]);
  });
});

describe('meshes and borders', () => {
  it('subsets polygons with reindexed triangles', () => {
    const mesh = subsetMesh(g, [2]);
    expect(mesh.data.length).toBe(2);
    expect(mesh.data.startIndices[2]).toBe(mesh.data.attributes.getPolygon.value.length / 2);
    expect(Math.max(...mesh.data.attributes.indices.value)).toBeLessThan(mesh.data.startIndices[2]);
    expect(subsetMesh(g, [2])).toBe(mesh);
  });

  it('outlines features as closed rings', () => {
    const rings = featureRings(g, [2]);
    expect(rings).toHaveLength(2);
    for (const r of rings) expect(r[0]).toEqual(r[r.length - 1]);
  });

  it('swaps one state to its detail and keeps the other lines', () => {
    const reg = { kind: 'borders', key: 'b', scope: [], order: [0], level: 'county', color: RED, width: 1, minZoom: 0, outline: false } as const;
    const detail = { ...g } as Geometry;
    const shapes = { hasDetail: () => true, peek: (_: ShapeKind, s?: string) => (s === '01' ? detail : s ? undefined : g) };
    const cache = new SceneCache(), regs = [reg];
    const [before] = compileBorders(input(regs, { shapes }), cache);
    const [after] = compileBorders(input(regs, { shapes, focus: new Set(['01', '13']) }), cache);
    expect(after.groups).toBe(before.groups);
    expect([...after.hidden]).toEqual(['01']);
    expect(after.detail).toEqual([{ key: '01', lines: g.innerBorders['01'] }]);
  });

  it('draws a region outline or the lines within its states', () => {
    const borders = (scope: Scope) => compileBorders(input([{ kind: 'borders', key: 'b', scope, order: [0], level: 'county', color: RED, width: 1, minZoom: 0, outline: false }]), new SceneCache())[0].groups.flatMap(g => g.lines);
    expect(borders(region('county', '13001'))).toHaveLength(2);
    expect(borders(region('state', '01'))).toEqual(g.innerBorders['01']);
    expect(borders([]).length).toBe(g.stateBorders.length + g.innerBorders['01'].length);
  });
});
