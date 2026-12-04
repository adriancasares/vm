import type { Topology } from 'topojson-specification';

// Three unit squares in a row: A and B in state 01, C in state 13 (plus a small island).
//   A | B | C      [island]
export const toy = {
  type: 'Topology',
  arcs: [
    [[1, 0], [0, 0], [0, 1], [1, 1]],
    [[1, 1], [1, 0]],
    [[1, 0], [2, 0]],
    [[2, 0], [2, 1]],
    [[2, 1], [1, 1]],
    [[2, 1], [3, 1], [3, 0], [2, 0]],
    [[5, 0], [5.5, 0], [5.5, 0.5], [5, 0.5], [5, 0]],
  ],
  objects: {
    units: {
      type: 'GeometryCollection',
      geometries: [
        { type: 'Polygon', id: '01001', properties: { name: 'A', state: '01' }, arcs: [[-2, -1]] },
        { type: 'Polygon', id: '01003', properties: { name: 'B', state: '01' }, arcs: [[2, 3, 4, 1]] },
        { type: 'MultiPolygon', id: '13001', properties: { name: 'C' }, arcs: [[[-4, -6]], [[6]]] },
      ],
    },
  },
} as unknown as Topology;
