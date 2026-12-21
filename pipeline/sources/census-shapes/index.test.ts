import { describe, expect, it } from "vitest";
import { adopt, detail, edgeMismatch, idDiff, ids, outerArcs, type Topology } from "./index.ts";

// Two counties side by side. Arc 0 is their shared line, arcs 1 and 2 the
// left and right outer edges, arc 3 an outer edge drawn across open water.
const square = (counties: unknown[], cds: unknown[]): Topology => ({
  type: "Topology",
  arcs: [
    [[1, 0], [1, 1]],
    [[1, 1], [0, 1], [0, 0], [1, 0]],
    [[1, 0], [2, 0], [2, 1], [1, 1]],
    [[1, 0], [3, 0], [3, 1], [1, 1]],
  ],
  objects: {
    counties: { type: "GeometryCollection", geometries: counties as never },
    cds: { type: "GeometryCollection", geometries: cds as never },
  },
});
const counties = [
  { type: "Polygon", id: "01001", arcs: [[1, 0]] },
  { type: "Polygon", id: "01003", arcs: [[2, ~0]] },
];

describe("census shapes", () => {
  it("accepts layers that cover the same land", () => {
    const t = square(counties, [{ type: "Polygon", id: "0101", arcs: [[1, 2]] }]);
    expect(outerArcs(t, "counties")).toEqual(new Set([1, 2]));
    expect(edgeMismatch(t, "counties", "cds")).toEqual({ counties: [], cds: [] });
  });

  it("reports a district edge that leaves the county shoreline", () => {
    const t = square(counties, [{ type: "Polygon", id: "0101", arcs: [[1, 3]] }]);
    expect(edgeMismatch(t, "counties", "cds")).toEqual({ counties: [2], cds: [3] });
  });

  it("compares ids with the current shapes", () => {
    const t = square(counties, []);
    expect(idDiff(ids(t, "counties"), ["01001", "01005"])).toEqual({ missing: ["01005"], extra: ["01003"] });
  });

  it("measures points and mean segment length, decoding quantized arcs", () => {
    const t = { ...square([counties[0]], []), transform: { scale: [10, 10], translate: [0, 0] } };
    t.arcs = [[[1, 0], [0, 1]], [[1, 1], [-1, 0], [0, -1], [1, 0]]];
    // Arc 0 is one 10 m segment; arc 1 is three 10 m segments.
    expect(detail(t, "counties")).toEqual({ points: 6, segment: 10 });
  });
});

describe("adopt", () => {
  it("copies reference order and properties and rejects different ids", () => {
    const built = square([
      { type: "Polygon", id: "01003", arcs: [[2, ~0]], properties: { name: "Census name" } },
      { type: "Polygon", id: "01001", arcs: [[1, 0]] },
    ], []);
    const reference = square([
      { type: "Polygon", id: "01001", properties: { id: "01001", name: "A County", state: "01" } },
      { type: "Polygon", id: "01003", properties: { id: "01003", name: "B County", state: "01" } },
    ], []);
    const out = adopt(built, "counties", reference).objects.counties.geometries;
    expect(out.map(g => [g.id, g.properties?.name, g.arcs])).toEqual([["01001", "A County", [[1, 0]]], ["01003", "B County", [[2, ~0]]]]);
    reference.objects.counties.geometries.pop();
    expect(() => adopt(built, "counties", reference)).toThrow("extra 01003");
  });
});
