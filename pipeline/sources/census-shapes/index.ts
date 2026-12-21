/** Checks for per-state shape files built from one shared topology. */

export interface Topology {
  type: "Topology";
  arcs: number[][][];
  objects: Record<string, { type: string; geometries: Geometry[] }>;
}

interface Geometry {
  id?: string;
  arcs?: unknown;
  properties?: { id?: string; name?: string; state?: string };
}

function arcCounts(geometries: Geometry[]) {
  const counts = new Map<number, number>();
  const walk = (a: unknown): void => {
    if (Array.isArray(a)) a.forEach(walk);
    else if (typeof a === "number") {
      const i = a < 0 ? ~a : a;
      counts.set(i, (counts.get(i) ?? 0) + 1);
    }
  };
  for (const g of geometries) walk(g.arcs);
  return counts;
}

/** Arcs used once in a layer: its outer edge, i.e. the state line and shoreline. */
export function outerArcs(topology: Topology, object: string) {
  const counts = arcCounts(topology.objects[object].geometries);
  return new Set([...counts].filter(([, n]) => n === 1).map(([i]) => i));
}

/**
 * Both layers must cover the same land: the same outer arcs, in the same
 * shared topology. Returns the arcs only one layer has on its edge.
 */
export function edgeMismatch(topology: Topology, a: string, b: string) {
  const ea = outerArcs(topology, a), eb = outerArcs(topology, b);
  return {
    [a]: [...ea].filter(i => !eb.has(i)),
    [b]: [...eb].filter(i => !ea.has(i)),
  };
}

export function ids(topology: Topology, object: string) {
  return topology.objects[object].geometries.map(g => String(g.id));
}

/** Compare the ids a build produced with the ids the current shapes use. */
export function idDiff(built: string[], expected: string[]) {
  const b = new Set(built), e = new Set(expected);
  return {
    missing: expected.filter(id => !b.has(id)).sort(),
    extra: built.filter(id => !e.has(id)).sort(),
  };
}

/** Vertex count and mean segment length (projected meters) per layer. */
export function detail(topology: Topology, object: string, keep: (g: Geometry) => boolean = () => true) {
  const used = arcCounts(topology.objects[object].geometries.filter(keep));
  let points = 0, length = 0, segments = 0;
  for (const i of used.keys()) {
    const arc = decode(topology, i);
    points += arc.length;
    for (let k = 1; k < arc.length; k++) {
      length += Math.hypot(arc[k][0] - arc[k - 1][0], arc[k][1] - arc[k - 1][1]);
      segments++;
    }
  }
  return { points, segment: segments ? length / segments : 0 };
}

function decode(topology: Topology & { transform?: { scale: number[]; translate: number[] } }, i: number) {
  const arc = topology.arcs[i];
  const t = topology.transform;
  if (!t) return arc;
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx; y += dy;
    return [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]];
  });
}

/**
 * Give a built object the ids, properties and feature order of the shapes it
 * replaces. Geography tables follow national shape order, so a redrawing must
 * keep it. Throws unless both have exactly the same ids.
 */
export function adopt(topology: Topology, object: string, reference: Topology, referenceObject = object) {
  const built = new Map(topology.objects[object].geometries.map(g => [String(g.id), g]));
  const order = reference.objects[referenceObject].geometries;
  const diff = idDiff([...built.keys()], order.map(g => String(g.id)));
  if (built.size !== topology.objects[object].geometries.length) throw new Error(`${object}: duplicate ids`);
  if (diff.missing.length || diff.extra.length) {
    throw new Error(`${object}: missing ${diff.missing.join(",") || "none"}, extra ${diff.extra.join(",") || "none"}`);
  }
  topology.objects[object].geometries = order.map(r => ({ ...built.get(String(r.id))!, id: r.id, properties: r.properties }));
  return topology;
}
