# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==2.0.1", "pyogrio==0.13.0", "pyproj==3.8.0", "shapely==2.2.0"]
# ///
"""Rebuild just the Ladle fixtures. See apps/components/README.md for attribution."""
import csv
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


def census(tmp):
    base = "https://www2.census.gov/geo/"
    urlretrieve(base + "tiger/TIGER2024/UAC20/tl_2024_us_uac20.zip", tmp / "ua.zip")
    urlretrieve(base + "docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
                tmp / "places.zip")
    ua = projected(pyogrio.raw.read(tmp / "ua.zip", where="GEOID20 = '03817'")[2][0])
    rings = [path(ring) + "Z" for poly in ua.simplify(175).geoms
             for ring in [poly.exterior, *poly.interiors] if geo.Polygon(ring).area > 200_000]
    with zipfile.ZipFile(tmp / "places.zip") as z:
        rows = csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]), encoding="latin-1"), delimiter="\t")
        places = {r[3].rsplit(" ", 1)[0]: project(float(r[-1]), float(r[-2])) for r in rows if r[0] == "GA"}
    return dict(bounds=[round(x) for x in ua.bounds], rings=rings, suburbs=labels(places, SUBURBS))


def overture(tmp):
    catalog = tmp / "collections.parquet"
    urlretrieve(f"https://stac.overturemaps.org/{RELEASE}/collections.parquet", catalog)
    duckdb.execute("install httpfs; load httpfs; set threads=4;")
    # Filter both the release index and its GeoParquet row groups to the Atlanta region.
    box = "bbox.xmin < -82.85 and bbox.xmax > -86 and bbox.ymin < 35 and bbox.ymax > 32.55"
    def extract(kind, fields, where):
        urls = duckdb.execute(f"select assets.aws.href from read_parquet(?) where collection=? and {box}",
                              [str(catalog), kind]).fetchall()
        return duckdb.execute(f"select st_aswkb(geometry) as geom, {fields} from read_parquet(?) "
                              f"where {box} and {where} order by geom", [[url for url, in urls]]).fetchall()

    points = {}
    for wkb, name in extract("division", 'names."primary"', "subtype in ('neighborhood','macrohood','microhood')"):
        p = projected(wkb)
        if abs(p.x - 1062165) < 20_000 and abs(p.y + 353524) < 20_000:
            points[name] = p.coords[0]

    roads, belt = [], []
    for wkb, routes in extract("segment", "routes", "subtype='road' and class in ('motorway','trunk') and subclass is null"):
        refs = {(r["network"], r["ref"]) for r in routes or []}
        if ("US:GA", "400") in refs or any(network == "US:I" for network, _ in refs):
            (belt if ("US:I", "285") in refs else roads).append(projected(wkb))

    def lines(parts):
        return sorted(path(line) for line in geo.line_merge(geo.MultiLineString(parts)).simplify(45).geoms)

    return dict(highways=lines(roads), perimeter=lines(belt), center=labels(points, "Five Points")[0],
                neighborhoods=labels(points, NEIGHBORHOODS))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        for name, data in [("census", census(tmp)), ("overture", overture(tmp))]:
            Path(__file__).with_name(name + ".json").write_text(json.dumps(data, indent=2) + "\n")
