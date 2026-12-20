import { describe, expect, it } from 'vitest';
import { decodeGeometry } from '../src/geometry/decode.ts';
import { borderPath, featurePaths } from '../src/scene/svgPaths.ts';
import { toy } from './fixtures/toy.ts';

describe('SVG paths', () => {
  it('groups islands with their feature and reuses paths when colors change', () => {
    const geometry = decodeGeometry({ topology: toy, object: 'units', level: 'county' });
    const paths = featurePaths(geometry);
    expect(paths).toHaveLength(3);
    expect(paths.map(d => d.match(/M/g)?.length)).toEqual([1, 1, 2]);
    expect(paths[2]).toContain('5.5,0.5');
    expect(featurePaths(geometry)).toBe(paths);
    expect(borderPath([[[0, 0], [1, 1]], [[2, 3], [4, 5]]])).toBe('M0,0 1,1M2,3 4,5');
  });

  it('preserves holes as separate closed rings within one even-odd path', () => {
    const geometry = decodeGeometry({
      level: 'state', object: 'states',
      topology: {
        type: 'Topology',
        objects: { states: { type: 'GeometryCollection', geometries: [{ type: 'Polygon', id: '01', arcs: [[0], [1]] }] } },
        arcs: [
          [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]],
          [[1, 1], [1, 2], [2, 2], [2, 1], [1, 1]],
        ],
      },
    });
    expect(featurePaths(geometry)).toEqual(['M0,0 5,0 5,5 0,5 0,0 ZM1,1 1,2 2,2 2,1 1,1 Z']);
  });
});
