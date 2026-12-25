import { expect, it } from 'vitest';
import { decodeGeometry } from '../src/geometry/decode.ts';
import type { FillLayer } from '../src/scene/compile.ts';
import { fullMesh } from '../src/scene/mesh.ts';
import { drawFills } from '../src/scene/SvgRenderer.tsx';
import { toy } from './fixtures/toy.ts';

const geometry = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
const mesh = fullMesh(geometry);
/** Counties of `clear` states are transparent, as when detailed shapes replace them. */
const fill = (clear = ''): FillLayer[] => [{
  id: 'fill', level: 'county', mesh, values: new Float32Array(geometry.ids.length),
  colors: new Uint8Array(Array.from(mesh.parts, p =>
    geometry.states[geometry.polygonFeature[p]] === clear ? [0, 0, 0, 0] : [255, 0, 0, 255]).flat()),
}];

it('takes a replaced state off the page and leaves the others alone', () => {
  const before = drawFills(fill(), new Map());
  const replaced = drawFills(fill('01'), before);
  // Hidden copies would give each county two paths with the same data-id.
  expect(replaced.get('fill/01')!.element).toBeNull();
  expect(replaced.get('fill/13')).toBe(before.get('fill/13'));
  expect(drawFills(fill(), replaced).get('fill/01')!.element).not.toBeNull();
});
