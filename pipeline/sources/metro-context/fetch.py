# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==2.0.1", "openpyxl==3.1.5", "pyogrio==0.13.0", "shapely==2.2.0"]
# ///
"""Download everything build.py needs into pipeline/raw/metro-context.

Safe to stop and repeat. Finished areas are kept, so only missing ones download.
See README.md.
"""
import hashlib
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import duckdb
import openpyxl
import pyogrio
import shapely as geo

RELEASE = "2026-12-16.0"
MIN_POPULATION = 250_000
HERE = Path(__file__).parent
RAW = HERE.parents[1] / "raw" / "metro-context"
CENSUS = "https://www2.census.gov/"
FILES = {
    "ua.zip": CENSUS + "geo/tiger/TIGER2024/UAC20/tl_2024_us_uac20.zip",
    "ua.xlsx": CENSUS + "geo/docs/reference/ua/2020_Census_ua_list_all.xlsx",
    "collections.parquet": f"https://stac.overturemaps.org/{RELEASE}/collections.parquet",
}
PLACES = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/{}/query?"
# Workers wait on the network, not the processor.
WORKERS = 6


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".part")
    temp.write_bytes(data)
    temp.rename(path)


def places():
    """Every 2020 place with its population, including unincorporated ones."""
    rows = []
    for layer, kind in [(26, "incorporated"), (28, "designated")]:
        offset = 0
        while True:
            query = urlencode(dict(where="1=1", outFields="GEOID,BASENAME,POP100,INTPTLAT,INTPTLON", returnGeometry="false",
                                   orderByFields="GEOID", resultOffset=offset, resultRecordCount=5000, f="json"))
            with urlopen(PLACES.format(layer) + query, timeout=60) as response:
                page = json.load(response)
            found = [f["attributes"] for f in page["features"]]
            rows += [[a["GEOID"], a["BASENAME"], kind, int(a["POP100"]), float(a["INTPTLON"]), float(a["INTPTLAT"])] for a in found]
            offset += len(found)
            if not found or not page.get("exceededTransferLimit"):
                break
    return json.dumps(sorted(rows), ensure_ascii=False, separators=(",", ":")).encode()


def shared():
    """Census files and the Overture index, checked against inputs.json."""
    pins_file = HERE / "inputs.json"
    pins = json.loads(pins_file.read_text()) if pins_file.exists() else {}
    for name, url in [*FILES.items(), ("places.json", None)]:
        path = RAW / name
        if not path.exists():
            save(path, urlopen(url, timeout=120).read() if url else places())
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if pins.setdefault(name, digest) != digest:
            path.rename(path.with_suffix(".changed"))
            raise SystemExit(f"{name} no longer matches inputs.json. Review it, then update the pin.")
    pins_file.write_text(json.dumps(pins, indent=2) + "\n")


def areas():
    """Urban areas in the 50 states and DC above the cutoff, largest first."""
    rows = openpyxl.load_workbook(RAW / "ua.xlsx", read_only=True).active.iter_rows(values_only=True)
    header = next(rows)
    code, name, population = (header.index(key) for key in ("UACE", "NAME", "POP"))
    found = [(r[code], r[name], r[population]) for r in rows if r[population] and r[population] >= MIN_POPULATION]
    return sorted((r for r in found if not r[1].endswith("PR")), key=lambda r: -r[2])


KINDS = {
    "division": ('names."primary" as name, subtype, wikidata, region, population',
                 "subtype in ('neighborhood','macrohood','microhood','locality')"),
    "segment": ("class, [{'network': r.network, 'ref': r.ref} for r in routes] as routes",
                "subtype='road' and class in ('motorway','trunk','primary') and subclass is null and len(routes) > 0"),
}


def output(id, kind):
    return RAW / RELEASE / f"{id}-{kind}.parquet"


def fetch(id, kind, wkb):
    """Freeways and main roads, or named places, in and around one urban area."""
    start = time.monotonic()
    west, south, east, north = geo.from_wkb(wkb).bounds
    box = (f"bbox.xmin < {east + .22} and bbox.xmax > {west - .22} "
           f"and bbox.ymin < {north + .2} and bbox.ymax > {south - .2}")
    fields, where = KINDS[kind]
    con = duckdb.connect()
    con.execute("load httpfs; load spatial; set threads=4; set http_retries=6; set enable_progress_bar=false")
    urls = [url for url, in con.execute(
        f"select assets.aws.href from read_parquet(?) where collection=? and {box}", [str(RAW / "collections.parquet"), kind]).fetchall()]
    temp = output(id, kind).with_suffix(".part")
    con.execute(f"copy (select st_aswkb(geometry) as geom, {fields} from read_parquet({urls!r}) "
                f"where {box} and {where} order by geom) to '{temp}' (format parquet, compression zstd)")
    temp.rename(output(id, kind))
    return time.monotonic() - start


if __name__ == "__main__":
    shared()
    (RAW / RELEASE).mkdir(exist_ok=True)
    chosen = areas()
    wanted = set(sys.argv[1:]) or {id for id, *_ in chosen}
    ids = ",".join(f"'{id}'" for id in wanted)
    raw = pyogrio.raw.read(RAW / "ua.zip", columns=["GEOID20"], where=f"GEOID20 in ({ids})")
    shapes = dict(zip(raw[3][0], raw[2]))
    missing = [(id, kind) for id, *_ in chosen if id in wanted for kind in KINDS if not output(id, kind).exists()]
    print(f"{len(chosen)} areas over {MIN_POPULATION:,}. {len(missing)} files to download.", flush=True)
    duckdb.execute("install httpfs; install spatial")
    names, failed = {id: name for id, name, _ in chosen}, set()
    with ProcessPoolExecutor(WORKERS) as pool:
        jobs = {pool.submit(fetch, id, kind, shapes[id]): (id, kind) for id, kind in missing}
        for n, job in enumerate(as_completed(jobs), 1):
            id, kind = jobs[job]
            try:
                print(f"{n}/{len(jobs)} {names[id]} {kind} {job.result():.0f} s", flush=True)
            except Exception as error:
                failed.add(id)
                print(f"{n}/{len(jobs)} {names[id]} {kind} failed: {error}", flush=True)
    if failed:
        raise SystemExit(f"Run again to retry: {' '.join(sorted(failed))}")
