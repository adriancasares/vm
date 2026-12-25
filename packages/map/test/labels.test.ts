import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitBounds, focusFrame } from '../src/camera.ts';
import { US_CITIES, type City } from '../src/cities.ts';
import { decodeGeometry } from '../src/geometry/decode.ts';
import { STATES, stateFips } from '../src/ids.ts';
import { compileFills, planRequests, SceneCache, type SceneInput } from '../src/scene/compile.ts';
import { compileLabels, labelBaselines, labelFrame, labelTransform, placeLabels, stateBoxPaint } from '../src/scene/LabelOverlay.tsx';
import type { CitiesRegistration, FillRegistration, LabelsRegistration } from '../src/scene/registry.ts';
import { toy } from './fixtures/toy.ts';

const topology = JSON.parse(readFileSync(new URL('../../../apps/components/public/geo/shapes/national.topojson', import.meta.url), 'utf8'));
const states = decodeGeometry({ topology, object: 'states', level: 'state' });
const counties = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
const defaults: LabelsRegistration = {
  key: 'base', kind: 'labels', level: 'state', order: [0], scope: [], fontSize: 12, color: 'black', halo: 'white', minZoom: 0,
};
const scene = (regs: SceneInput['regs'], focus?: string): SceneInput => ({
  id: 'map', base: 'state', focus: focus ? new Set([focus]) : undefined, regs, dimOthers: true, failed: new Set(),
  shapes: { hasDetail: level => level === 'county', peek: level => level === 'state' ? states : counties },
});
const layout = (input: SceneInput, width = 980, zoom = 0) => {
  const g = input.base === 'state' ? states : counties;
  const focus = input.focus && [...input.focus][0];
  const camera = fitBounds(focus ? g.stateBounds[focus] : g.bounds, width, 600, 24);
  const labels = compileLabels(input, new SceneCache());
  return placeLabels({ camera, labels, size: { width, height: 600 }, zoom }, (text, size) => text.length * size * 0.65);
};

describe('map labels', () => {
  it('fits all states and DC at desktop size, with callouts and fewer labels in tight spaces', () => {
    const input = scene([defaults]);
    const full = layout(input);
    expect(full).toHaveLength(STATES.length);
    expect(full.find(p => p.text === 'DC')?.leader).toBeDefined();
    const narrow = layout(input, 310);
    expect(narrow.length).toBeGreaterThan(0);
    expect(narrow.length).toBeLessThan(full.length);
    expect(narrow.every(p => p.x >= 0 && p.x <= 310)).toBe(true);
  });

  it('centers capitals and balances a numeric pair around the same anchor', () => {
    for (const font of [10, 12, 16]) {
      const capHeight = 0.72;
      const single = labelBaselines(100, font, capHeight);
      expect(single.title - font * capHeight / 2).toBeCloseTo(100);
      expect(single.value).toBeUndefined();
      const pair = labelBaselines(100, font, capHeight, '0');
      const top = pair.title - font * capHeight;
      expect(pair.title).toBeLessThan(100);
      expect(pair.value!).toBeGreaterThan(100);
      expect((top + pair.value!) / 2).toBeLessThan(100);
      expect((top + pair.value!) / 2).toBeGreaterThan(99.5);
    }
  });

  it('keeps two-line labels inside the broad part of irregular states', () => {
    const camera = fitBounds(states.bounds, 980, 600, 24);
    const scale = 2 ** camera.zoom;
    const full = layout(scene([{ ...defaults, subtitle: '12.3' }]));
    for (const postal of ['CA', 'FL', 'ID', 'LA']) {
      const { x, y } = full.find(p => p.label.postal === postal)!;
      for (const dx of [-12, 12]) for (const dy of [-9, 9]) {
        expect(onLand({
          state: stateFips(postal)!,
          x: camera.target[0] + (x + dx - 490) / scale,
          y: camera.target[1] - (y + dy - 300) / scale,
        }), `${postal} at ${dx}, ${dy}`).toBe(true);
      }
    }
  });

  it('matches subtitle records by canonical ID and keeps zero without printing missing values', () => {
    const input = scene([{ ...defaults, subtitle: { TX: 0, '06': '52.4%', OR: null, WA: NaN, ID: Infinity } }]);
    const labels = compileLabels(input, new SceneCache());
    expect(labels.filter(l => l.subtitle).map(l => [l.key, l.subtitle]).sort()).toEqual([
      ['state/06', '52.4%'], ['state/48', '0'],
    ]);
    expect(layout(scene([{ ...defaults, subtitle: 42 }], '48'))[0].label.subtitle).toBe('42');
  });

  it('reserves space for both lines and never renders a subtitle without its label', () => {
    const reg: LabelsRegistration = {
      ...defaults, level: 'county', text: id => id === '13001' ? null : 'A',
      subtitle: (id, name) => id === '01001' && name === 'A' ? '1234567890' : 1,
    };
    const input = { ...scene([reg]), base: 'county' as const };
    expect(layout(input, 200).map(p => p.label.subtitle)).toEqual(['1234567890']);
    expect(layout(input, 980).map(p => p.label.subtitle)).toEqual(['1234567890', '1']);
  });

  it('keeps callouts in order when only some states have subtitles', () => {
    const result = layout(scene([{ ...defaults, subtitle: { RI: 0, DE: 12, MD: 10 } }]));
    const rows = result.filter(p => p.leader).sort((a, b) => a.y - b.y);
    expect(rows.map(p => p.text)).toEqual(['MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC']);
  });

  it('replaces only leader lines with ordered boxes and keeps numeric subtitles on small screens', () => {
    const input = scene([{ ...defaults, subtitle: { MA: 0, DC: '12.3%' } }]);
    const labels = compileLabels(input, new SceneCache());
    for (const size of [{ width: 980, height: 610 }, { width: 350, height: 220 }]) {
      const camera = fitBounds(states.bounds, size.width, size.height, 24);
      const result = placeLabels({ camera, labels, size, zoom: 0, northeastBoxes: new Map() }, t => t.length * 7);
      const rows = result.filter(p => p.tile);
      expect(result.some(p => p.leader)).toBe(false);
      expect(rows.map(p => p.text)).toEqual(['MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC']);
      expect(rows[0].label.subtitle).toBe('0');
      expect(rows[6].label.subtitle).toBe('12.3%');
      let previousBottom = 0;
      for (const { x, y, tile } of rows) {
        expect(y - tile!.height / 2).toBeGreaterThan(previousBottom);
        expect(x + tile!.width / 2).toBeLessThan(size.width);
        previousBottom = y + tile!.height / 2;
      }
      expect(previousBottom).toBeLessThan(size.height);
    }
  });

  it('uses the same fill color, feature and value as a scoped state pick and respects hidden text', () => {
    const scope = [{ level: 'state' as const, ids: new Set(['25', '44']) }];
    const fill: FillRegistration = {
      kind: 'fill', key: 'regional', level: 'state', scope, order: [0], values: { MA: 27 },
      paint: () => [12, 34, 56, 255], patternBackground: [255, 255, 255, 255],
    };
    const input = scene([fill, defaults, {
      ...defaults, key: 'regional-label', scope, text: id => id === '25' ? 'Mass.' : null,
    }]);
    const [layer] = compileFills(input, new SceneCache());
    const northeastBoxes = stateBoxPaint([layer]);
    const labels = compileLabels(input, new SceneCache());
    const size = { width: 980, height: 610 };
    const camera = fitBounds(states.bounds, size.width, size.height);
    const result = placeLabels({ camera, labels, size, zoom: 0, northeastBoxes }, t => t.length * 7);
    expect(result.some(p => p.label.postal === 'RI')).toBe(false);
    const paint = result.find(p => p.text === 'Mass.')!.tile!.paint!;
    expect(paint.layer.id).toBe(layer.id);
    expect(paint.fill).toBe('rgba(12,34,56,1)');
    const feature = states.polygonFeature[layer.mesh.parts[paint.index]];
    expect(states.ids[feature]).toBe('25');
    expect(layer.values[feature]).toBe(27);
    const focused = compileLabels({ ...input, focus: new Set(['25']) }, new SceneCache());
    expect(placeLabels({ camera, labels: focused, size, zoom: 0, northeastBoxes }, () => 32)[0].tile).toBeUndefined();
  });

  it('uses geometry IDs and state names for custom text, honoring scope, order, missing text and zoom', () => {
    const scope = [{ level: 'state' as const, ids: new Set(['48']) }];
    const input = scene([
      { ...defaults, key: 'first', scope, text: 'First', minZoom: 1 },
      { ...defaults, key: 'second', scope, order: [1], text: (id, name) => id + ' ' + name, minZoom: 1 },
      { ...defaults, order: [2], text: id => id === '48' ? 'National' : null },
    ]);
    expect(layout(input).map(p => p.text)).toEqual(['National']);
    expect(layout(input, 980, 1).map(p => p.text)).toEqual(['48 Texas']);
    expect(layout(scene([defaults], '48')).map(p => p.text)).toEqual(['Texas']);
  });

  it('requests just the scoped detail file and projects its anchors once, even with national shapes loaded', () => {
    const scope = [{ level: 'state' as const, ids: new Set(['01']) }];
    const input = scene([{ ...defaults, level: 'county', scope }], '01');
    expect(planRequests(input).map(r => r.key)).toEqual(['state', 'county/01']);
    const result = layout({ ...input, base: 'county' });
    expect(result.map(p => p.text)).toEqual(['A', 'B']);
    expect(result[0].x).toBeLessThan(result[1].x);
    expect(result[0].y).toEqual(300);
  });
});

// Check the actual simplified coastlines, including both insets. Some Census
// place reference points fall over water even inside the state's bounds.
function onLand({ state, x, y }: Pick<City, 'state' | 'x' | 'y'>) {
  const { ids, positions, polygonFeature, startIndices, ringStarts } = states;
  let inside = false;
  let part = 0;
  for (let r = 0; r < ringStarts.length - 1; r++) {
    const start = ringStarts[r], end = ringStarts[r + 1];
    while (start >= startIndices[part + 1]) part++;
    if (ids[polygonFeature[part]] !== state) continue;
    for (let i = start, j = end - 1; i < end; j = i++) {
      const ax = positions[i * 2], ay = positions[i * 2 + 1];
      const bx = positions[j * 2], by = positions[j * 2 + 1];
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
  }
  return inside;
}

describe('city overlays', () => {
  const cities: CitiesRegistration = {
    key: 'cities', kind: 'cities', order: [1], scope: [], cities: US_CITIES, national: false,
    fontSize: 12, color: 'black', halo: 'white', minZoom: 0,
  };

  it('covers every state and DC with unique places on the shipped land geometry', () => {
    expect(new Set(US_CITIES.map(c => c.state))).toEqual(new Set(STATES.map(([id]) => id)));
    expect(new Set(US_CITIES.map(c => c.id)).size).toBe(US_CITIES.length);
    expect(US_CITIES.filter(city => !onLand(city))).toEqual([]);
  });

  it('defaults to focused cities, respects scopes and needs no extra files', () => {
    expect(layout(scene([cities]))).toEqual([]);
    const input = scene([cities], '48');
    expect(planRequests(input).map(r => r.key)).toEqual(['state']);
    const texas = layout(input);
    expect(texas.map(p => p.text)).toContain('Austin');
    expect(texas.every(p => p.dot && p.label.key.startsWith('city/48/'))).toBe(true);
    const scope = [{ level: 'state' as const, ids: new Set(['15']) }];
    expect(layout(scene([{ ...cities, scope }], '48'))).toEqual([]);
    expect(layout(scene([{ ...cities, scope, national: true }])).map(p => p.text)).toEqual(['Honolulu']);
  });

  it('formats city subtitles from the selected place', () => {
    const reg: CitiesRegistration = { ...cities, subtitle: city => city.name === 'Austin' ? 0 : null };
    const shown = layout(scene([reg], '48'));
    expect(shown.filter(p => p.label.subtitle).map(p => [p.text, p.label.subtitle])).toEqual([['Austin', '0']]);
  });

  it('keeps the first of colliding custom places and accepts postal codes', () => {
    const city = { ...US_CITIES.find(c => c.name === 'Austin')!, state: 'TX' };
    const custom = { ...cities, cities: [city, { ...city, name: 'Same position' }] };
    const places = layout(scene([custom], '48'));
    expect(places.map(p => p.text)).toEqual(['Austin']);
    expect(places[0].dot?.x).toBeLessThan(places[0].x);
  });
});

describe('labels during camera motion', () => {
  const size = { width: 980, height: 600 };
  const fitted = (focus?: string) => ({
    size, camera: fitBounds(focus ? states.stateBounds[focus] : states.bounds, size.width, size.height),
    zoom: 0, labels: compileLabels(scene([defaults], focus), new SceneCache()),
  });
  const national = fitted(), texas = fitted('48');

  it('fades complete endpoint layouts and preserves opacity across a reversal', () => {
    const start = labelFrame(1, undefined, national)!;
    const leaving = labelFrame(1 / 12, start, texas)!;
    expect(leaving.labels).toBe(national.labels);
    expect(leaving.opacity).toBeCloseTo(0.5);
    expect(labelFrame(0.5, start, texas)).toBeUndefined();
    const entering = labelFrame(11 / 12, start, texas)!;
    expect(entering.labels).toBe(texas.labels);
    expect(entering.opacity).toBeCloseTo(0.5);
    expect(labelFrame(0, entering, national)).toEqual(entering);
    expect(labelFrame(1, entering, national)).toEqual(start);
    expect(labelFrame(1, start, { ...texas, labels: [] })).toBeUndefined();
  });

  it('keeps fixed layouts aligned with the same geographic anchors throughout the zoom', () => {
    for (const t of [0, 0.1, 0.9, 1]) {
      const current = focusFrame(national.camera, texas.camera, t);
      const layout = t < 0.5 ? national.camera : texas.camera;
      const { x, y, ratio } = labelTransform(layout, current, size);
      const [ax, ay] = texas.camera.target;
      const px = size.width / 2 + (ax - layout.target[0]) * 2 ** layout.zoom;
      const py = size.height / 2 - (ay - layout.target[1]) * 2 ** layout.zoom;
      expect(x + ratio * px).toBeCloseTo(size.width / 2 + (ax - current.target[0]) * 2 ** current.zoom);
      expect(y + ratio * py).toBeCloseTo(size.height / 2 - (ay - current.target[1]) * 2 ** current.zoom);
    }
  });

  it('keeps each name on its side of the dot, and prepares names past the edges', () => {
    const size = { width: 800, height: 600 };
    const cities: City[] = [{ state: '48', name: 'Middle', x: 0, y: 0, national: true }, { state: '48', name: 'Beyond', x: 5000, y: 0, national: true }];
    const reg: CitiesRegistration = { key: 'c', kind: 'cities', cities, national: true, scope: [], order: [0], fontSize: 12, minZoom: 0 };
    const labels = compileLabels(scene([reg]), new SceneCache());
    const place = (x: number, options = {}) =>
      placeLabels({ camera: { target: [x, 0, 0], zoom: Math.log2(0.1) }, labels, size, zoom: 0 }, t => t.length * 7, options);
    const [first] = place(0);
    expect(place(0).map(p => p.text)).toEqual(['Middle']);
    expect(place(0, { overscan: 200 }).map(p => p.text)).toEqual(['Middle', 'Beyond']);
    // Near the right edge a fresh layout would flip the name to the left.
    expect(place(-2500)[0].side).not.toBe(first.side);
    expect(place(-2500, { sides: new Map([[first.label.key, first.side!]]) })[0].side).toBe(first.side);
  });
});
