import { expect, it } from 'vitest';
import { decodeGeometry } from '../src/geometry/decode.ts';
import type { RGBA } from '../src/palette.ts';
import type { BorderLayer, FillLayer } from '../src/scene/compile.ts';
import { deckLayers } from '../src/scene/layers.ts';
import { fullMesh } from '../src/scene/mesh.ts';
import type { BordersRegistration } from '../src/scene/registry.ts';
import { toy } from './fixtures/toy.ts';

const g = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
const mesh = fullMesh(g);
const BLACK: RGBA = [0, 0, 0, 255];
const fill = (id: string): FillLayer => ({ id, level: 'county', mesh, colors: new Uint8Array(mesh.parts.length * 4), values: new Float32Array(g.ids.length) });
const border = (id: string, level: BordersRegistration['level']): BorderLayer => ({
  id, groups: [{ key: '01', lines: [[[0, 0], [1, 1]]] }], hidden: new Set(), detail: [],
  reg: { kind: 'borders', key: id, scope: [], order: [0], level, color: BLACK, width: 1, minZoom: 0, outline: false },
});

it('draws water over fills and district lines, and state lines over water', () => {
  const layers = deckLayers([fill('fill')], [border('state', 'state'), border('cd', 'cd')], [fill('water')]);
  expect(layers.map(l => l.id)).toEqual(['fill', 'cd', 'water', 'state']);
});
