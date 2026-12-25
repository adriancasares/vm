# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==2.0.1", "pyogrio==0.13.0", "pyproj==3.8.0", "shapely==2.2.0"]
# ///
"""Rebuild the metro Ladle fixtures. See apps/components/README.md for attribution."""
import csv
import sys
import io
import json
import tempfile
import zipfile
from pathlib import Path
from urllib.request import urlretrieve

import duckdb
import pyogrio
import pyproj
import shapely as geo

RELEASE = "2026-12-16.0"
ALBERS = "+proj=aea +lon_0=-96 +lat_0=37.5 +lat_1=29.5 +lat_2=45.5 +ellps=WGS84"
project = pyproj.Transformer.from_crs("EPSG:4326", ALBERS, always_xy=True).transform

# Editorial order determines which labels survive collisions.
SUBURBS = (
    "Marietta|Decatur|Roswell|Lawrenceville|McDonough|Douglasville|Alpharetta|Peachtree City|"
    "Sandy Springs|Smyrna|Duluth|East Point|Kennesaw|Conyers|Stone Mountain|Cumming|Stockbridge|"
    "College Park|Fayetteville|Johns Creek|Woodstock|Canton|Snellville|Newnan|Buford|Brookhaven|"
    "Tucker|Dunwoody|Norcross|South Fulton|Jonesboro|Fairburn|Lithonia|Mableton|Acworth|Chamblee|"
    "Hapeville|Lilburn|Doraville|Riverdale|Union City|Milton|Vinings|Forest Park|Peachtree Corners|"
    "Suwanee|Dallas|Loganville|Covington|Dacula|Powder Springs|Clarkston|Avondale Estates|North Decatur"
)
NEIGHBORHOODS = (
    "Buckhead|Midtown|West End|East Atlanta Village|Old Fourth Ward|Bankhead|Druid Hills|Cumberland|"
    "Summerhill|Candler Park|Virginia Highland|Adamsville|Inman Park|Sweet Auburn|Grove Park|"
    "Lakewood Heights|Little Five Points|Cascade Heights|Pittsburgh|Lindbergh|Kirkwood|Ansley Park|"
    "Mechanicsville|Vine City|Home Park|Reynoldstown|Cabbagetown|Atlantic Station|Adams Park|"
    "Castleberry Hill|Lake Claire|Westview|Peoplestown|Dixie Hills|Brookwood|Hammond Park|"
    "Glenwood Park|Edgewood|Collier Heights|Ben Hill|Lenox Park|Rivermeade"
)


def projected(wkb):
    return geo.transform(geo.from_wkb(wkb), project, interleaved=False)


def labels(points, names):
    return [dict(name=name, state="13", x=round(points[name][0]), y=round(points[name][1]))
            for name in names.split("|")]


def path(line):
    return "M" + " ".join(f"{round(x)},{round(y)}" for x, y in line.coords)


# Census urban area, Overture locality, prominent interstates, other routes.
METROS = {
    "atlanta": ("03817", "Atlanta", ["285"], [("US:GA", "400")]),
    "dallas": ("22042", "Dallas", ["635", "820"], [("US:US", "75"), ("US:TX", "183")]),
    "los-angeles": ("51445", "Los Angeles", ["405"], [("US:US", "101"), ("US:CA", "60"), ("US:CA", "91")]),
    "st-louis": ("77770", "Saint Louis", ["270", "255"], []),
}


def census(tmp, area, city):
    ua = geo.transform(area, project, interleaved=False)
    rings = [path(ring) + "Z" for poly in ua.simplify(175).geoms
             for ring in [poly.exterior, *poly.interiors] if geo.Polygon(ring).area > 200_000]
    with zipfile.ZipFile(tmp / "places.zip") as z:
        rows = csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]), encoding="latin-1"), delimiter="\t")
        places = {r[1]: (r[3].rsplit(" ", 1)[0], *project(float(r[-1]), float(r[-2])))
                  for r in rows if r[1].isdigit()}
    if city == "Atlanta":
        # Preserve the curated order of the original fixed-view demo.
        suburbs = labels({name: (x, y) for id, (name, x, y) in places.items() if id.startswith("13")}, SUBURBS)
    else:
        with open(tmp / "pop.csv", encoding="latin-1") as f:
            population = {r["STATE"] + r["PLACE"]: int(r["POPESTIMATE2024"])
                          for r in csv.DictReader(f) if r["SUMLEV"] == "162"}
        suburbs = []
        geo.prepare(ua)
        for id in sorted(population, key=population.get, reverse=True):
            if id not in places or population[id] < 5000:
                continue
            name, x, y = places[id]
            if name != city.replace("Saint ", "St. ") and geo.contains_xy(ua, x, y):
                suburbs.append(dict(name=name, state=id[:2], x=round(x), y=round(y)))
    return dict(bounds=[round(x) for x in ua.bounds], rings=rings, suburbs=suburbs)


def overture(tmp, area, city, prominent, extra, suburbs):
    west, south, east, north = area.bounds
    box = (f"bbox.xmin < {east+.22} and bbox.xmax > {west-.22} "
           f"and bbox.ymin < {north+.2} and bbox.ymax > {south-.2}")
    if city == "Atlanta":
        box = "bbox.xmin < -82.85 and bbox.xmax > -86 and bbox.ymin < 35 and bbox.ymax > 32.55"

    def extract(kind, fields, where):
        urls = duckdb.execute(f"select assets.aws.href from read_parquet(?) where collection=? and {box}",
                              [str(tmp / "collections.parquet"), kind]).fetchall()
        return duckdb.execute(f"select st_aswkb(geometry) as geom, {fields} from read_parquet(?) "
                              f"where {box} and {where} order by geom", [[url for url, in urls]]).fetchall()

    # Use named neighborhoods with Wikidata links as a quality filter. These are
    # orientation points, not an official or exhaustive neighborhood inventory.
    points = {}
    names = {p["name"] for p in suburbs}
    neighborhoods = []
    center = None
    geo.prepare(area)
    for wkb, name, kind, wiki, region in extract("division", 'names."primary", subtype, wikidata, region',
            "subtype in ('neighborhood','macrohood','microhood','locality')"):
        p = projected(wkb)
        if city == "Atlanta":
            if kind != "locality" and abs(p.x - 1062165) < 20_000 and abs(p.y + 353524) < 20_000:
                points[name] = p.coords[0]
            continue
        if not name or not region or not geo.contains(area, geo.from_wkb(wkb)):
            continue
        place = dict(name=name, state=region.removeprefix("US-"), x=round(p.x), y=round(p.y))
        if kind == "locality":
            if name == city:
                center = place
        elif wiki and name not in names and len(name) <= 24 and not name.endswith(" PID"):
            neighborhoods.append(place)
            names.add(name)
    if city == "Atlanta":
        center = labels(points, "Five Points")[0]
        neighborhoods = labels(points, NEIGHBORHOODS)
    if not center or not neighborhoods:
        raise ValueError(f"Missing label coverage for {city}")

    roads, belt = [], []
    for wkb, routes in extract("segment", "routes",
            "subtype='road' and class in ('motorway','trunk') and subclass is null"):
        refs = {(r["network"], r["ref"]) for r in routes or []}
        if refs.intersection(extra) or any(network == "US:I" for network, _ in refs):
            highlight = any(("US:I", ref) in refs for ref in prominent)
            (belt if highlight else roads).append(projected(wkb))

    def lines(parts):
        return sorted(path(line) for line in geo.line_merge(geo.MultiLineString(parts)).simplify(45).geoms)

    return dict(highways=lines(roads), perimeter=lines(belt), center=center, neighborhoods=neighborhoods)


def refresh(tmp, slug):
    id, city, prominent, extra = METROS[slug]
    area = geo.from_wkb(pyogrio.raw.read(tmp / "ua.zip", where=f"GEOID20 = '{id}'")[2][0])
    land = census(tmp, area, city)
    context = overture(tmp, area, city, prominent, extra, land["suburbs"])
    out = Path(__file__).parent / slug
    out.mkdir(exist_ok=True)
    for name, data in [("census", land), ("overture", context)]:
        (out / f"{name}.json").write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        base = "https://www2.census.gov/"
        urlretrieve(base + "geo/tiger/TIGER2024/UAC20/tl_2024_us_uac20.zip", tmp / "ua.zip")
        urlretrieve(base + "geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
                    tmp / "places.zip")
        urlretrieve(base + "programs-surveys/popest/datasets/2020-2024/cities/totals/sub-est2024.csv", tmp / "pop.csv")
        urlretrieve(f"https://stac.overturemaps.org/{RELEASE}/collections.parquet", tmp / "collections.parquet")
        duckdb.execute("install httpfs; load httpfs; set threads=4;")
        for slug in sys.argv[1:] or METROS:
            refresh(tmp, slug)
