import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitBounds } from '../src/camera.ts';
import { decodeGeometry } from '../src/geometry/decode.ts';
import { STATES } from '../src/ids.ts';
import { planRequests, SceneCache, type SceneInput } from '../src/scene/compile.ts';
import { compileLabels, placeLabels } from '../src/scene/LabelOverlay.tsx';
import type { LabelsRegistration } from '../src/scene/registry.ts';
import { toy } from './fixtures/toy.ts';

const topology = JSON.parse(readFileSync(new URL('../../../apps/components/public/geo/shapes/national.topojson', import.meta.url), 'utf8'));
const states = decodeGeometry({ topology, object: 'states', level: 'state' });
const counties = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
const defaults: LabelsRegistration = {
  key: 'base', kind: 'labels', level: 'state', order: [0], scope: [], fontSize: 12, color: 'black', halo: 'white', minZoom: 0,
};
const scene = (regs: SceneInput['regs'], focus?: string): SceneInput => ({
  id: 'map', base: 'state', focus, regs, dimOthers: true, failed: new Set(),
  shapes: { hasDetail: level => level === 'county', peek: level => level === 'state' ? states : counties },
});
const layout = (input: SceneInput, width = 980, zoom = 0) => {
  const g = input.base === 'state' ? states : counties;
  const camera = fitBounds(input.focus ? g.stateBounds[input.focus] : g.bounds, width, 600, 24);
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
