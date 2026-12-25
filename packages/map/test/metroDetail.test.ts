import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Camera } from '../src/camera.ts';
import { decodeMetro, type MetroArea, type MetroFile, type MetroIndex, type MetroShapes } from '../src/metros/data.ts';
import { metroLabels, metroOpacity, nearbyMetros, type Metro } from '../src/metros/detail.ts';
import { contains, inside, maskMesh } from '../src/metros/reveal.ts';
import { MetroSource } from '../src/metros/source.ts';
import { placeLabels } from '../src/scene/LabelOverlay.tsx';
import { deckLayers, metroLayers } from '../src/scene/layers.ts';
import type { MetroRegistration } from '../src/scene/registry.ts';

const root = new URL('../../../apps/components/public/geo/metros/', import.meta.url);
const index: MetroIndex = JSON.parse(readFileSync(new URL('index.json', root), 'utf8'));
const load = (id: string): MetroShapes => decodeMetro(JSON.parse(readFileSync(new URL(`${id}.json`, root), 'utf8')));
const area = (id: string) => index.metros.find(m => m.id === id)!;
const metro = (id: string): Metro => ({ area: area(id), shapes: load(id) });
const [NEW_YORK, ATLANTA] = ['63217', '03817'];

const style: MetroRegistration = {
  kind: 'metros', show: 'always', key: 'm', scope: [], order: [0], urban: 'outline', highways: true, suburbs: true, neighborhoods: true, density: 'balanced',
  attribution: true, urbanColor: [0, 0, 0, 255], highwayColor: [255, 255, 255, 255], neighborhoodColor: '#fff', fontSize: 12,
};
const size = { width: 900, height: 700 };
/** `scale` in pixels per kilometer. */
const at = (id: string, scale: number): Camera => ({ target: [area(id).center[2], area(id).center[3], 0], zoom: Math.log2(scale / 1000) });

describe('metro files', () => {
  it('exist for every area in the index and decode to finite shapes', () => {
    const files = readdirSync(root).filter(f => f !== 'index.json');
    expect(files.sort()).toEqual(index.metros.map(m => `${m.id}.json`).sort());
    for (const { id, bounds: [l, b, r, t], center: [, state, x, y] } of index.metros) {
      const shapes = load(id);
      expect(shapes.id).toBe(id);
      expect(state).toMatch(/^[A-Z]{2}$/);
      expect(shapes.triangles.length).toBeGreaterThan(0);
      expect(shapes.positions.every(Number.isFinite)).toBe(true);
      expect(shapes.triangles.every(i => i < shapes.positions.length / 2)).toBe(true);
      expect(shapes.roads.length + shapes.loops.length).toBeGreaterThan(0);
      expect(x > l - 1000 && x < r + 1000 && y > b - 1000 && y < t + 1000).toBe(true);
    }
  });

  it('cut holes out of the urban area', () => {
    const square = (x: number, y: number, n: number) => [x, y, n, 0, 0, n, -n, 0, 0, -n];
    const file: MetroFile = { id: '1', urban: [[square(0, 0, 10), square(2, 2, 4)]], outline: [], focus: [], roads: [], loops: [], places: [], neighborhoods: [] };
    const { positions: p, triangles: t } = decodeMetro(file);
    let total = 0;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i], t[i + 1], t[i + 2]].map(n => [p[2 * n], p[2 * n + 1]]);
      total += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    }
    expect(total).toBe(100 - 16);
  });
});

describe('what is near', () => {
  it('is nothing until the map is close, then grows to include neighbors', () => {
    expect(nearbyMetros(index.metros, at(ATLANTA, 0.2), size)).toEqual([]);
    expect(metroOpacity(at(ATLANTA, 1.5), 'always')).toBe(0);
    expect(metroOpacity(at(ATLANTA, 4), 'always')).toBe(1);
    expect(nearbyMetros(index.metros, at(ATLANTA, 6), size).map(m => m.id)).toEqual([ATLANTA]);
    const corridor = nearbyMetros(index.metros, at(NEW_YORK, 2), size);
    expect(corridor.length).toBeGreaterThan(10);
    expect(corridor.length).toBeLessThanOrEqual(40);
  });

  it('keeps the closest when there are too many', () => {
    const many: MetroArea[] = Array.from({ length: 60 }, (_, i) => ({ ...area(ATLANTA), id: `${i}`, bounds: [i * 1000, 0, i * 1000 + 10, 10] }));
    const near = nearbyMetros(many, { target: [0, 0, 0], zoom: Math.log2(2 / 1000) }, size);
    expect(near.map(m => m.id)).toEqual(Array.from({ length: 40 }, (_, i) => `${i}`));
  });
});

describe('names', () => {
  const visible = (id: string, scale: number, reg = style) => placeLabels(
    { camera: at(id, scale), size, zoom: 5, labels: metroLabels([metro(id)], reg) }, (text, px) => text.length * px * 0.6).map(p => p.text);

  it('start with the main city, then suburbs, then neighborhoods', () => {
    expect(visible(ATLANTA, 2)[0]).toBe('Atlanta');
    const wide = visible(ATLANTA, 6);
    expect(wide).toContain('Marietta');
    expect(wide).not.toContain('Midtown');
    expect(visible(ATLANTA, 60)).toContain('Midtown');
  });

  it('follow the density, and only include what is asked for', () => {
    const count = (density: MetroRegistration['density']) => visible(ATLANTA, 8, { ...style, density }).length;
    expect(count('minimal')).toBeLessThan(count('balanced'));
    expect(count('balanced')).toBeLessThan(count('detailed'));
    expect(visible(ATLANTA, 60, { ...style, suburbs: false, neighborhoods: false })).toEqual(['Atlanta']);
  });

  it('never drop out while zooming in on them', () => {
    const labels = metroLabels([metro(NEW_YORK)], style);
    expect(labels.every(l => l.minScale! > 0)).toBe(true);
    const names = new Set(labels.map(l => l.key));
    expect(names.size).toBe(labels.length);
  });
});

it('draws over every border and leaves the standard map untouched when off', () => {
  expect(deckLayers([], [], [])).toEqual([]);
  const ids = (reg: MetroRegistration) => metroLayers({ id: 'x', metros: [metro(ATLANTA)], reg, opacity: 1 }).map(l => l.id);
  expect(ids(style)).toEqual([`x-${ATLANTA}-lines`]);
  expect(ids({ ...style, urban: 'fill', highways: false })).toEqual([`x-${ATLANTA}-urban`]);
  expect(ids({ ...style, urban: false, highways: false })).toEqual([]);
  const shown = metro(ATLANTA);
  const [first, again, restyled] = [style, style, { ...style }].map(reg => metroLayers({ id: 'x', metros: [shown], reg, opacity: 1 })[0].props as unknown as {
    data: unknown[]; getWidth: (d: unknown, i: { index: number }) => number;
  });
  expect(again.data).toBe(first.data);
  expect(restyled.data).not.toBe(first.data);
  // The outline's casing comes before the line it sits under.
  expect(first.getWidth(0, { index: 0 })).toBeGreaterThan(first.getWidth(0, { index: shown.shapes.outline.length }));
  expect(metroLayers({ id: 'x', metros: [shown], reg: style, opacity: 1 }).every(l => l.props.pickable === false)).toBe(true);
});

describe('one area at a time', () => {
  const hover: MetroRegistration = { ...style, show: 'hover' };

  it('names every area and adds local names only for the one shown', () => {
    const quiet = metroLabels([], hover, index.metros);
    expect(quiet).toHaveLength(index.metros.length);
    expect(quiet.every(l => l.metro && !l.revealed)).toBe(true);
    const shown = metroLabels([metro(ATLANTA)], hover, index.metros);
    expect(shown[0]).toMatchObject({ text: 'Atlanta', metro: ATLANTA });
    expect(shown.filter(l => l.metro)).toHaveLength(index.metros.length);
    expect(shown.find(l => l.text === 'Marietta')).toMatchObject({ revealed: true });
    // Shown from farther out than when every area draws at once.
    expect(metroOpacity(at(ATLANTA, 1), 'hover')).toBe(1);
    expect(metroOpacity(at(ATLANTA, 0.5), 'hover')).toBe(0);
  });

  it('dims exactly what is outside the area, whatever its shape', () => {
    for (const { id, center: [, , x, y] } of index.metros) {
      const shapes = load(id);
      expect(inside(shapes, x, y), id).toBe(true);
      const { positions: p, triangles: t } = maskMesh(shapes);
      const area = (ring: number[][]) => Math.abs(ring.reduce((sum, [ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length];
        return sum + ax * by - bx * ay;
      }, 0)) / 2;
      let dimmed = 0;
      for (let i = 0; i < t.length; i += 3) dimmed += area([t[i], t[i + 1], t[i + 2]].map(n => [p[2 * n], p[2 * n + 1]]));
      const kept = shapes.focus.reduce((sum, [outer, ...gaps]) => sum + area(outer) - gaps.reduce((s, g) => s + area(g), 0), 0);
      expect(kept, id).toBeGreaterThan(1e8);
      expect(Math.abs(8e6 * 6e6 - dimmed - kept) / kept, id).toBeLessThan(0.001);
    }
  });

  it('knows its own places from a neighbor’s', () => {
    const { shapes, area: { center: [, , x, y] } } = metro(NEW_YORK);
    const stamford = metro(index.metros.find(m => m.name.startsWith('Bridgeport'))!.id).area.center;
    expect(contains(shapes, { x, y }) || inside(shapes, x, y)).toBe(true);
    expect(contains(shapes, { x: stamford[2], y: stamford[3] })).toBe(false);
  });

  it('fades highways with the surroundings and keeps the outline on top', () => {
    const shown = metro(ATLANTA);
    const layers = () => metroLayers({ id: 'x', metros: [shown], reg: hover, opacity: 0.5, dim: [255, 255, 255, 255] });
    expect(layers().map(l => l.id)).toEqual(['roads', 'dim', 'outline'].map(part => `x-${ATLANTA}-${part}`));
    // A fade must not upload the shapes again.
    const [a, b] = [layers(), layers()];
    a.forEach((l, i) => expect(l.props.data).toBe(b[i].props.data));
  });
});

describe('loading', () => {
  const shapes = (id: string, bytes = 10) => ({ id, bytes }) as MetroShapes;
  /** Downloads finish only when told to. */
  function slow(budget = 1000, bytes = 10) {
    const started: string[] = [];
    const finish = new Map<string, (ok?: boolean) => void>();
    const read = {
      index: vi.fn(async () => index),
      metro: (id: string) => new Promise<MetroShapes>((resolve, reject) => {
        started.push(id);
        finish.set(id, (ok = true) => (ok ? resolve(shapes(id, bytes)) : reject(new Error('offline'))));
      }),
    };
    return { source: new MetroSource(read, budget), read, started, finish: async (id: string, ok?: boolean) => { finish.get(id)!(ok); await new Promise(r => setTimeout(r)); } };
  }

  it('downloads four at a time, newest request first, and skips what was withdrawn', async () => {
    const { source, started, finish } = slow();
    const left = new AbortController();
    const running = ['a', 'b', 'c', 'd'].map(id => source.load(id));
    const passed = source.load('passed', left.signal);
    const wanted = source.load('wanted');
    await Promise.resolve();
    expect(started).toEqual(['a', 'b', 'c', 'd']);
    left.abort();
    const withdrawn = expect(passed).rejects.toMatchObject({ name: 'AbortError' });
    await finish('a');
    await finish('b');
    await withdrawn;
    expect(started).toEqual(['a', 'b', 'c', 'd', 'wanted']);
    await finish('wanted');
    await expect(wanted).resolves.toMatchObject({ id: 'wanted' });
    await expect(running[0]).resolves.toMatchObject({ id: 'a' });
  });

  it('keeps a request alive while any map still wants it', async () => {
    const { source, started, finish } = slow();
    for (const id of ['a', 'b', 'c', 'd']) void source.load(id);
    const left = new AbortController();
    void source.load('shared', left.signal);
    void source.load('shared');
    left.abort();
    await Promise.resolve();
    await finish('a');
    expect(started).toEqual(['a', 'b', 'c', 'd', 'shared']);
  });

  it('retries an area or an index that failed, and frees its slot', async () => {
    const { source, read, started, finish } = slow();
    const failed = source.load('a');
    await Promise.resolve();
    const rejected = expect(failed).rejects.toThrow('offline');
    await finish('a', false);
    await rejected;
    expect(source.peek('a')).toBeUndefined();
    const again = source.load('a');
    await Promise.resolve();
    expect(started).toEqual(['a', 'a']);
    await finish('a');
    await expect(again).resolves.toMatchObject({ id: 'a' });

    read.index.mockRejectedValueOnce(new Error('offline'));
    await expect(source.index()).rejects.toThrow('offline');
    await expect(source.index()).resolves.toBe(index);
    await source.index();
    expect(read.index).toHaveBeenCalledTimes(2);
  });

  it('stays within its budget but never drops an area on screen', async () => {
    const { source, finish } = slow(25);
    const release = source.retain('a');
    for (const id of ['a', 'b', 'c']) { void source.load(id); await Promise.resolve(); await finish(id); }
    expect(source.bytes).toBeLessThanOrEqual(25);
    expect(source.peek('a')).toBeDefined();
    expect(source.peek('b')).toBeUndefined();
    release();
  });
});
