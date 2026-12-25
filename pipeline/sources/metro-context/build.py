# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==2.0.1", "openpyxl==3.1.5", "pyogrio==0.13.0", "pyproj==3.8.0", "shapely==2.2.0"]
# ///
"""Turn the files from fetch.py into one small JSON file per metro and an index.

Works offline and is deterministic. See README.md.
"""
import argparse
import gzip
import json
import math
import re
import shutil
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import duckdb
import numpy as np
import pyogrio
import pyproj
import shapely as geo

from fetch import RAW, RELEASE, areas, output

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
OUT = HERE.parents[1] / "dist" / "metro-context"
INSTALLED = ROOT / "apps/components/public/geo/metros"
GEO = ROOT / "apps/components/public/geo"

MIN_PLACE = 5_000
# With this many places or fewer, include those down to a smaller size.
FEW_PLACES = (6, 1_000)
# A place is labeled once the nearest place that outranks it is this many km away
# on a map of that scale. Ranking once here keeps labels steady while panning.
GAPS = [32, 20, 12, 7, 4, 2, 1]
ATTRIBUTION = "U.S. Census Bureau. Overture Maps Foundation. © OpenStreetMap contributors."

# The map's shapes use mapshaper's albersusa, which moves Alaska and Hawaii.
MAIN = pyproj.Proj("+proj=aea +lon_0=-96 +lat_0=37.5 +lat_1=29.5 +lat_2=45.5 +ellps=WGS84")
INSETS = [
    # bounds in degrees, projection, origin in degrees, position in meters, scale
    ((-172.26, 50.89, -127, 73.21), pyproj.Proj("+proj=aea +lat_1=55 +lat_2=70 +lat_0=65 +lon_0=-148 +ellps=WGS84"), (-152, 63), (-1882782, -969242), 0.37),
    ((-160.5, 18.72, -154.57, 22.58), pyproj.Proj("+proj=aea +lat_1=19 +lat_2=24 +lat_0=20.9 +lon_0=-156.5 +ellps=WGS84"), (-157, 21), (-1050326, -1055362), 1),
]


def projection(lon, lat):
    """The projection for shapes around a point, as a function of arrays."""
    for (w, s, e, n), proj, origin, (px, py), scale in INSETS:
        if w <= lon <= e and s <= lat <= n:
            ox, oy = proj(*origin)

            def inset(x, y):
                x, y = proj(x, y)
                return (x - ox) * scale + px, (y - oy) * scale + py
            return inset
    return MAIN


def city_names(name):
    """'Louisville/Jefferson County, KY--IN' gives ['Louisville']."""
    parts = name.rsplit(", ", 1)[0].split("--")
    return [clean(p) for p in parts]


# Official names that readers wouldn't recognize.
NAMES = {"San Buenaventura (Ventura)": "Ventura", "Boise City": "Boise", "Barnstable Town": "Barnstable"}


def clean(name):
    name = NAMES.get(name, name)
    name = re.sub(r"\s*\(.*\)", "", name).split("/")[0]
    name = re.sub(r"-(Davidson|Fayette|Richmond County).*", "", name)
    return re.sub(r" (metropolitan|metro|consolidated|unified) government$| Borough$", "", name).strip()


def same(name):
    return re.sub(r"^(saint|st\.?) ", "st ", name.lower())


def delta(line):
    """Whole meters. The first point, then steps."""
    result, px, py = [], 0, 0
    for i, (x, y) in enumerate(line.coords):
        x, y = round(x), round(y)
        if i and x == px and y == py:
            continue
        result += [x - px, y - py]
        px, py = x, y
    return result


def tiers(places, taken, first=0, gaps=GAPS):
    """Give each place the widest spacing at which it still has room, in rank
    order. The `first` few always get room, however close they are."""
    result = [p | {"gap": 20} for p in places[:first]]
    placed, left = [*taken, *((p["x"], p["y"]) for p in result)], places[first:]
    for gap in gaps:
        rest = []
        for p in left:
            if any(math.hypot(p["x"] - x, p["y"] - y) < gap * 1000 for x, y in placed):
                rest.append(p)
            else:
                placed.append((p["x"], p["y"]))
                result.append(p | {"gap": gap})
        left = rest
    return result


def networks(lines):
    """Length of the road network each line belongs to. Ramps are left out, so
    freeways that pass within 300 m of each other count as connected."""
    if not len(lines):
        return np.array([])
    joined = geo.get_parts(geo.union_all(geo.buffer(lines, 150, quad_segs=1)))
    group = geo.STRtree(joined).nearest(geo.get_point(lines, 0))
    return np.bincount(group, geo.length(lines), len(joined))[group]


def merge(parts, tolerance=45):
    merged = geo.line_merge(geo.MultiLineString(parts)) if parts else None
    if merged is None or merged.is_empty:
        return []
    return [line.simplify(tolerance) for line in (merged.geoms if merged.geom_type == "MultiLineString" else [merged])]


def single(lines, apart=110):
    """One line per freeway. Sources draw each direction separately, which looks
    like a double road. Keep the longest, and only what runs beyond the ones kept."""
    kept = []
    for line in sorted(lines, key=lambda l: (-l.length, l.wkb)):
        near = [k for k in kept if geo.dwithin(k, line, apart)]
        if not near:
            kept.append(line)
            continue
        rest = line.difference(geo.union_all(geo.buffer(near, apart, quad_segs=2)))
        for piece in getattr(rest, "geoms", [rest]):
            if piece.length < 900:
                continue
            # Reach back to the road it left, so junctions stay joined.
            points = list(piece.coords)
            for end in (0, -1):
                tip = geo.Point(points[end])
                road = min(near, key=tip.distance)
                if tip.distance(road) < apart * 1.5:
                    points.insert(0 if end == 0 else len(points), road.interpolate(road.project(tip)).coords[0])
            kept.append(geo.LineString(points))
    return kept


def join(lines, reach=700):
    """Extend road ends to a freeway they stop short of. Interchanges are drawn as
    ramps, which are left out, so freeways that meet there would show a gap."""
    tree, result = geo.STRtree(lines), []
    for i, line in enumerate(lines):
        points = list(line.coords)
        for end in (0, -1):
            tip = geo.Point(points[end])
            near = [lines[j] for j in tree.query(tip, "dwithin", reach) if j != i]
            if near:
                road = min(near, key=tip.distance)
                if tip.distance(road) > 1:
                    points.insert(0 if end == 0 else len(points), road.interpolate(road.project(tip)).coords[0])
        result.append(geo.LineString(points))
    return result


def footprint(area, land):
    """The built-up area without small gaps or islands, as polygons that reach the
    water, and the edges of those that aren't shoreline, as lines."""
    smooth = area.simplify(100).buffer(1800, quad_segs=3).buffer(-2600, quad_segs=3).buffer(800, quad_segs=3).simplify(120)
    parts = sorted(getattr(smooth, "geoms", [smooth]), key=lambda p: -p.area)
    # Without the parts that fall in another's gap, so none are nested.
    parts = [p for i, p in enumerate(parts) if not i or p.area > 12e6 and not any(geo.Polygon(q.exterior).contains(p) for q in parts[:i])]
    gaps = lambda poly: [r for r in poly.interiors if geo.Polygon(r).area > 25e6]
    smooth = geo.union_all([geo.Polygon(p.exterior, gaps(p)) for p in parts])

    coast = land.boundary.buffer(900, quad_segs=2)
    inland = smooth.boundary.intersection(land).difference(coast)
    inland = geo.line_merge(inland) if inland.geom_type == "MultiLineString" else inland
    lines = [line for line in getattr(inland, "geoms", [inland]) if line.length > 3000]

    # Smoothing leaves strips along the shore. Past it there is only water.
    whole = smooth.union(coast.simplify(100).intersection(smooth.buffer(1500, quad_segs=2)))
    whole = [p for p in getattr(whole, "geoms", [whole]) if p.area > 1e6]
    return [geo.Polygon(p.exterior, gaps(p)).simplify(20) for p in whole], lines


def rows(id, kind, where="true"):
    cursor = duckdb.connect().execute(f"select * from read_parquet('{output(id, kind)}') where {where}")
    names = [c[0] for c in cursor.description]
    return [dict(zip(names, r)) for r in cursor.fetchall()]


def roads(id, area, project):
    segments = rows(id, "segment", "class in ('motorway', 'trunk')")
    lines = geo.transform(geo.from_wkb([r["geom"] for r in segments]), project, interleaved=False)
    freeways, highways, loops = [], [], defaultdict(list)
    for r, line in zip(segments, lines):
        refs = {(x["network"], x["ref"]) for x in r["routes"] if (x["network"] or "").startswith("US:")}
        interstate = {ref for network, ref in refs if network == "US:I" and ref}
        if not refs:
            continue
        if r["class"] == "trunk" and not interstate:
            if any(network == "US:US" for network, _ in refs):
                highways.append(line)
            continue
        # Three-digit interstates that start with an even digit go around a city.
        around = sorted(ref for ref in interstate if re.fullmatch(r"[2468]\d\d", ref))
        (loops[around[0]] if around else freeways).append(line)
    for ref in list(loops):
        # Both directions count, so this is a road of about 12 km.
        if sum(line.length for line in loops[ref]) < 25_000:
            freeways += loops.pop(ref)
    notes = []
    everything = geo.MultiLineString(freeways + sum(loops.values(), []))
    if everything.intersection(area.simplify(500)).length < 30_000:
        notes.append("few freeways, so US highways are included")
        freeways += highways
    ring = single(merge([line for ref in sorted(loops) for line in loops[ref]]))
    plain = single(merge(freeways))
    joined = join(plain + ring)
    plain, ring = joined[:len(plain)], joined[len(plain):]
    # Drop stray pieces, such as a lane tagged apart from its freeway.
    keep = networks(np.array(plain + ring)) > 6_000
    return ([line for line, k in zip(plain, keep) if k], [line for line, k in zip(ring, keep[len(plain):]) if k], sorted(loops), notes)


def build(id, name, population, wkb, places, override, land):
    area_degrees = geo.from_wkb(wkb)
    west, south, east, north = area_degrees.bounds
    project = projection((west + east) / 2, (south + north) / 2)
    area = geo.transform(area_degrees, project, interleaved=False)
    geo.prepare(area)
    at = lambda lon, lat: dict(zip("xy", map(round, project(lon, lat))))
    notes = []

    urban = []
    outline = area.simplify(175)
    for poly in outline.geoms if outline.geom_type == "MultiPolygon" else [outline]:
        if poly.area > 200_000:
            urban.append([delta(ring) for ring in [poly.exterior, *poly.interiors] if geo.Polygon(ring).area > 200_000])

    # Named points: cities from Overture sit downtown, unlike Census centroids.
    divisions = [d | {"point": geo.from_wkb(d["geom"])} for d in rows(id, "division", "name is not null")]
    inside = [d for d in divisions if d["region"] and geo.contains_xy(area, *project(d["point"].x, d["point"].y))]
    towns = [dict(name=clean(n), state=geoid[:2], population=pop, **at(lon, lat))
             for geoid, n, _, pop, lon, lat in places
             if west <= lon <= east and south <= lat <= north and pop >= FEW_PLACES[1]]
    towns = [t for t in towns if geo.contains_xy(area, t["x"], t["y"])]
    large = [t for t in towns if t["population"] >= MIN_PLACE]
    towns = large if len(large) > FEW_PLACES[0] else towns
    towns.sort(key=lambda t: (-t["population"], t["name"]))
    cities = city_names(name)

    center = None
    for city in [override["center"]] if "center" in override else cities:
        found = [d for d in inside if d["subtype"] == ("locality" if "center" not in override else d["subtype"]) and same(d["name"]) == same(city)]
        found.sort(key=lambda d: -(d["population"] or 0))
        town = next((t for t in towns if same(t["name"]) == same(city)), None)
        if found:
            region = found[0]["region"].removeprefix("US-")
            center = dict(name=cities[0] if "center" in override else town["name"] if town else city, state=region,
                          **at(found[0]["point"].x, found[0]["point"].y))
        elif town:
            center = {k: town[k] for k in ("name", "state", "x", "y")}
            notes.append(f"center uses the Census point for {city}")
        if center:
            break
    if not center:
        raise ValueError(f"No center for {name}")

    named = {same(center["name"])}
    # Other cities in the area's name come first, then the largest.
    rank = {same(c): i for i, c in enumerate(cities)}
    if "places" in override:
        rank = {same(n): i for i, n in enumerate(override["places"])}
        towns = [t for t in towns if same(t["name"]) in rank]
        extra = {same(t["name"]) for t in towns}
        for n in override["places"]:
            match = next((p for p in places if p[0][:2] == override["state"] and same(clean(p[1])) == same(n)), None)
            if same(n) not in extra and match:
                towns.append(dict(name=n, state=match[0][:2], population=match[3], **at(match[4], match[5])))
    towns.sort(key=lambda t: rank.get(same(t["name"]), len(rank)))
    suburbs = []
    for t in towns:
        if same(t["name"]) not in named:
            named.add(same(t["name"]))
            suburbs.append(t)

    kinds = {"macrohood": 0, "neighborhood": 1, "microhood": 2}
    local = [d for d in inside if d["subtype"] in kinds and len(d["name"]) <= 24
             and not re.search(r" (PID|HOA|Subdivision|Apartments|Estates Phase .*)$|\d{3}", d["name"])]
    if "neighborhoods" in override:
        away = lambda d: math.dist(project(d["point"].x, d["point"].y), (center["x"], center["y"]))
        order = {n: i for i, n in enumerate(override["neighborhoods"])}
        local = sorted((d for d in local if d["name"] in order), key=lambda d: (order[d["name"]], away(d)))
    else:
        # A Wikidata link is a sign that people use the name.
        local = sorted((d for d in local if d["wikidata"]), key=lambda d: (
            -(d["population"] or 0) if d["subtype"] == "macrohood" else 0, kinds[d["subtype"]], -(d["population"] or 0), d["name"]))
    # Two suburbs can share a neighborhood name. The first one listed is kept.
    neighborhoods = []
    for d in local:
        # Makakilo City is Makakilo, which is already listed as a place.
        if not named & {same(d["name"]), same(d["name"]).removesuffix(" city")}:
            named.add(same(d["name"]))
            neighborhoods.append(dict(name=clean(d["name"]), state=d["region"].removeprefix("US-"), population=d["subtype"] == "macrohood" and d["population"], **at(d["point"].x, d["point"].y)))

    focus, edges = footprint(area, land)
    plain, ring, loops, road_notes = roads(id, area, project)
    notes += road_notes
    here = [(center["x"], center["y"])]
    leading = override.get("first") or sum(same(t["name"]) in rank for t in suburbs)
    boroughs = override.get("first_neighborhoods") or sum((n["population"] or 0) >= 100_000 for n in neighborhoods)
    postal = {fips: code for code, fips in postal_codes().items()}
    center["state"] = postal.get(center["state"], center["state"])
    pack = lambda list: [[p["name"], postal.get(p["state"], p["state"]), p["x"], p["y"], p["gap"]] for p in list]
    metro = dict(
        id=id, urban=urban, outline=[delta(line) for line in edges],
        focus=[[delta(ring) for ring in [p.exterior, *p.interiors]] for p in focus], roads=[delta(line) for line in plain], loops=[delta(line) for line in ring],
        places=pack(tiers(suburbs, here, leading)), neighborhoods=pack(tiers(neighborhoods, here, boroughs, [g for g in GAPS if g <= 12])),
    )
    states = name.rsplit(", ", 1)[1].split("--")
    entry = dict(
        id=id, name="–".join(cities[:2]) if len(cities[0]) + len(cities[-1]) < 40 else cities[0], population=population, states=states,
        center=[center["name"], center["state"], center["x"], center["y"]], bounds=[round(v) for v in area.bounds],
    )
    return entry, metro, dict(loops=loops, notes=notes), check(entry, metro, area, land, plain + ring, notes)


def check(entry, metro, area, land, lines, notes):
    """Problems a person should look at. Adds to `notes` where the sources have little to show."""
    problems = []
    _, state, x, y = entry["center"]
    if area.distance(geo.Point(x, y)) > 1000:
        problems.append("center is outside the urban area")
    w, s, e, n = entry["bounds"]
    span = max(e - w, n - s)
    if not 10_000 < span < 320_000:
        problems.append(f"urban area is {span / 1000:.0f} km across")
    total = sum(line.length for line in lines)
    if not lines:
        problems.append("no highways")
    else:
        largest = networks(np.array(lines)).max() / total
        if largest < 0.6:
            problems.append(f"largest connected highway network is {largest:.0%} of the total")
        if geo.distance(geo.MultiLineString(lines), geo.Point(x, y)) > 25_000:
            problems.append("no highway within 25 km of the center")
    for key in ("places", "neighborhoods"):
        if not metro[key]:
            notes.append(f"no {key}")
    names = [p[0] for key in ("places", "neighborhoods") for p in metro[key]] + [entry["center"][0]]
    if len(set(names)) != len(names):
        problems.append("repeated name")
    if any(re.search(r"[(/]|government|balance", n) for n in names):
        problems.append("unclean name")
    for point in [entry["center"], *metro["places"], *metro["neighborhoods"]]:
        where = geo.Point(point[2], point[3])
        if area.distance(where) > 25_000:
            problems.append(f"{point[0]} is far from the urban area")
        if land.distance(where) > 500:
            problems.append(f"{point[0]} is in the water")
    return problems


def read_shapes(path, level):
    """Polygons by id from one of the map's TopoJSON files."""
    topology = json.loads(path.read_text())
    if not topology["arcs"]:
        return {}  # An inland state's water.
    (sx, sy), (tx, ty) = topology["transform"]["scale"], topology["transform"]["translate"]
    arcs = []
    for arc in topology["arcs"]:
        x = y = 0
        points = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            points.append((x * sx + tx, y * sy + ty))
        arcs.append(points)

    def ring(indices):
        points = []
        for i in indices:
            arc = arcs[i] if i >= 0 else arcs[~i][::-1]
            points += arc[1:] if points else arc
        return points
    result = {}
    for i, s in enumerate(topology["objects"][level]["geometries"]):
        if not s.get("arcs"):
            continue
        polygons = [s["arcs"]] if s["type"] == "Polygon" else s["arcs"]
        result[s.get("id", i)] = geo.make_valid(geo.MultiPolygon([geo.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in polygons]))
    return result


def states_near(wkb, national, reach=10_000):
    west, south, east, north = geo.from_wkb(wkb).bounds
    x, y = projection((west + east) / 2, (south + north) / 2)(np.array([west, west, east, east]), np.array([south, north, south, north]))
    box = geo.box(x.min(), y.min(), x.max(), y.max())
    return [fips for fips, shape in national.items() if shape.distance(box) < reach]


def land_near(states):
    """Land as the zoomed map draws it: each state's detail, less its coastal water."""
    land = []
    for fips in states:
        counties = geo.union_all(list(read_shapes(GEO / f"shapes/state/{fips}.topojson", "counties").values()))
        water = list(read_shapes(GEO / f"water/state/{fips}.topojson", "water").values())
        land.append(counties.difference(geo.union_all(water)) if water else counties)
    # Close hairline gaps along state lines, which aren't shorelines.
    return geo.union_all(geo.buffer(land, 60, quad_segs=1))


def postal_codes():
    pairs = re.findall(r"\['(\d\d)', '([A-Z]{2})'", (ROOT / "packages/map/src/ids.ts").read_text())
    return {postal: fips for fips, postal in pairs}


def in_states(entries, metros):
    """Every point must fall in its own state on the map's shapes. Catches projection mistakes."""
    postal = postal_codes()
    shapes = read_shapes(GEO / "shapes/national.topojson", "states")
    problems = defaultdict(list)
    for entry in entries:
        points = [entry["center"], *metros[entry["id"]]["places"], *metros[entry["id"]]["neighborhoods"]]
        for name, state, x, y, *_ in points:
            fips = postal[state]
            # The national shapes leave out some islands. Detailed land is checked above.
            if shapes[fips].distance(geo.Point(x, y)) > 10_000:
                problems[entry["id"]].append(f"{name} is outside {state} on the map")
    return problems


def dump(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("ids", nargs="*", help="urban area codes, or every area")
    parser.add_argument("--install", action="store_true", help="copy into apps/components/public/geo/metros")
    args = parser.parse_args()
    chosen = [a for a in areas() if not args.ids or a[0] in args.ids]
    absent = [name for id, name, _ in chosen if not all(output(id, k).exists() for k in ("division", "segment"))]
    if absent:
        raise SystemExit(f"Run fetch.py first. {len(absent)} areas are missing: {', '.join(absent[:5])}")
    codes = ",".join(f"'{a[0]}'" for a in chosen)
    raw = pyogrio.raw.read(RAW / "ua.zip", columns=["GEOID20"], where=f"GEOID20 in ({codes})")
    shapes = dict(zip(raw[3][0], raw[2]))
    all_places = json.loads((RAW / "places.json").read_text())
    overrides = json.loads((HERE / "overrides.json").read_text())
    with ProcessPoolExecutor() as pool:
        # Neighboring states too, or the edge of the land would look like a shoreline.
        national = read_shapes(GEO / "shapes/national.topojson", "states")
        around = {id: tuple(sorted(states_near(shapes[id], national))) for id, *_ in chosen}
        land = {states: pool.submit(land_near, states) for states in set(around.values())}
        jobs = [pool.submit(build, id, name, pop, shapes[id], all_places, overrides.get(id, {}), land[around[id]].result())
                for id, name, pop in chosen]
        built = [job.result() for job in jobs]

    entries, metros = [b[0] for b in built], {b[0]["id"]: b[1] for b in built}
    outside = in_states(entries, metros)
    review = {}
    for entry, metro, facts, problems in built:
        problems += outside[entry["id"]]
        if problems or facts["notes"]:
            review[entry["id"]] = dict(name=entry["name"], problems=problems, notes=facts["notes"])
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    sizes = {}
    for id, metro in metros.items():
        data = dump(metro)
        (OUT / f"{id}.json").write_bytes(data)
        sizes[id] = len(gzip.compress(data))
    index = dump(dict(version=1, source=f"Census 2020 urban areas, Overture {RELEASE}", attribution=ATTRIBUTION, license="ODbL-1.0", metros=entries))
    (OUT / "index.json").write_bytes(index)
    (OUT / "review.json").write_text(json.dumps(review, indent=2, ensure_ascii=False) + "\n")
    print(f"{len(entries)} areas, {sum(sizes.values()) / 1e6:.1f} MB compressed. Index {len(gzip.compress(index)) / 1000:.0f} KB. "
          f"Largest: {', '.join(f'{m[1]} {sizes[m[0]] / 1000:.0f} KB' for m in sorted(((i, metros and next(e['name'] for e in entries if e['id'] == i)) for i in sizes), key=lambda m: -sizes[m[0]])[:3])}")
    thin = [r["name"] for r in review.values() if "no neighborhoods" in r["notes"]]
    print(f"No neighborhood names in {len(thin)} areas. To review:")
    for r in review.values():
        if r["problems"]:
            print(f"  {r['name']}: {'; '.join(r['problems'][:4])}{' …' if len(r['problems']) > 4 else ''}")
    if args.install:
        if args.ids:
            raise SystemExit("--install replaces every area. Run it without ids.")
        shutil.rmtree(INSTALLED, ignore_errors=True)
        shutil.copytree(OUT, INSTALLED, ignore=shutil.ignore_patterns("review.json"))
        shutil.copy(OUT / "review.json", HERE / "review.json")
