# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pyreadr==0.5.4", "beautifulsoup4==4.14.3", "openpyxl==3.1.5"]
# ///
"""Build the local 2016–25 general-election inventory from pinned returns."""
import csv
import hashlib
import io
import json
import re
import sys
import time
import zipfile
from collections import defaultdict
from functools import cache
from pathlib import Path

import openpyxl
import pyreadr
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from backup import download

CACHE = HERE.parents[1] / "raw/backfill"
PINS = json.loads((HERE / "inputs.json").read_text())
SHAPES = HERE.parents[2] / "apps/components/public/geo/shapes/national.topojson"
UNITS = json.loads(SHAPES.read_text())["objects"]["counties"]["geometries"]
RACES = {}
UNASSIGNED = []


def fetch(name):
    url, digest = PINS[name]
    file = CACHE / name
    if not file.exists():
        if name.endswith(".html"):
            time.sleep(2)
        convert = {"convert": county_grid} if name.endswith(".html") else {}
        data = download(url, digest, timeout=120, retries=3, **convert)
    else:
        data = file.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Source changed: {url}")
    if not file.exists():
        file.write_bytes(data)
    return file


def race(key, file, detail=""):
    entry = RACES.setdefault(key, {"units": {}, "sources": [], "winner": None})
    source = [file, detail]
    if source not in entry["sources"]:
        entry["sources"].append(source)
    return entry


def add(entry, unit, party, votes):
    if not unit or int(votes) != votes or votes < 0 or entry["winner"]:
        raise ValueError((unit, party, votes))
    if unit == "46113":  # Shannon renamed Oglala Lakota
        unit = "46102"
    counts = entry["units"].setdefault(unit, [0, 0, 0])
    counts[{"DEM": 0, "REP": 1}.get(party, 2)] += int(votes)


def triple(entry, unit, d, r, total):
    for party, votes in zip(("DEM", "REP", "OTHER"), (d, r, total - d - r)):
        add(entry, unit, party, votes)


def federal():
    for kind in ("long", "no_ballot"):
        file = f"us_county_results_{kind}.csv"
        for row in csv.DictReader(fetch(file).open()):
            y, state, office = row["year"], row["state_po"], row["office"]
            if y < "2016" or office == "president" or row.get("stage") == "runoff":
                continue
            key = f"{office}-{y}-{state}"
            if key in ("senate-2022-AR", "senate-2022-ID"):
                continue  # use the full county grids including Phillips and Power
            if (y, state) in (("2016", "NH"), ("2018", "DE")):
                continue
            if office == "house":
                seat = row["district"]
                # Unnumbered lines have the same ticket as the numbered lines
                # in these two races. Delaware has a single statewide seat.
                if not seat:
                    seat = {("2022", "AZ"): "07", ("2022", "WA"): "08",
                            ("2016", "DE"): "00"}.get((y, state))
                if not seat or (state == "RI" and seat == "00"):
                    UNASSIGNED.append(row)
                    continue
                key += "-" + ("al" if seat == "00" else seat)
            entry = race(key, file, row["source"])
            if kind == "no_ballot":
                if entry["units"] or entry["winner"] not in (None, row["candidate"]):
                    raise ValueError(key)
                entry["winner"] = row["candidate"]
                entry.setdefault("unopposedUnits", []).append(row["county_fips"])
            else:
                add(entry, row["county_fips"], row["party_group"], int(row["votes"]))


def alaska():
    for year in (2016, 2018, 2020):
        file = f"ak{year % 100}.txt"
        for row in csv.reader(fetch(file).open(encoding="latin1")):
            if not row:
                continue
            label = row[1].strip(' "').replace(".", "").upper()
            office = {"US REPRESENTATIVE": "house", "US SENATOR": "senate",
                      "GOVERNOR/LT GOVERNOR": "governor"}.get(label)
            if not office or row[-5].startswith(("Number of Precincts", "Registered Voters", "Times Counted")):
                continue
            match = re.match(r"(?:District |HD)?(\d+)", row[0])
            unit = f"HD{int(match[1]):02}"
            key = f"{office}-{year}-AK" + ("-al" if office == "house" else "")
            add(race(key, file), unit, row[-4].strip(' "'), int(row[-2]))


def hawaii():
    for year in (2016, 2020):
        file = f"hi{year}.txt"
        for row in csv.DictReader(fetch(file).open()):
            title = row["Contest_title"]
            seat = {"U.S. Representative, Dist I": "01", "U.S. Representative, Dist II": "02"}.get(title)
            if not seat and title != "U.S. Senator":
                continue
            key = f"house-{year}-HI-{seat}" if seat else f"senate-{year}-HI"
            # Pre-2022 state House districts, with Kalawao reported with Maui.
            district = int(row["Precinct_Name"].split("-")[0])
            unit = next(code for end, code in [(7, "15001"), (13, "15009"), (16, "15007"), (51, "15003")]
                        if district <= end)
            party = {"(D)": "DEM", "(R)": "REP"}.get(row["Candidate_name"].split()[0])
            add(race(key, file), unit, party, sum(int(row[k]) for k in ("Absentee_votes", "Early_votes", "Election_Votes")))


def maryland():
    doc = BeautifulSoup(fetch("md7").read_bytes(), "html.parser")
    units = {"Baltimore City": "24510", "Baltimore": "24005", "Howard": "24027"}
    sums = [0] * 5
    for row in doc.select("tr"):
        cells = [x.get_text(strip=True) for x in row.select("th,td")]
        if cells and cells[0] in units:
            votes = [int(v.replace(",", "")) for v in cells[1:]]
            sums = [a + b for a, b in zip(sums, votes, strict=True)]
            rep, dem, rep_write, dem_write, other = votes
            triple(race("house-2020-MD-07", "md7"), units[cells[0]], dem + dem_write, rep + rep_write, sum(votes))
        if cells and cells[0] == "Totals":
            if sums != [int(v.split()[0].replace(",", "")) for v in cells[1:]]:
                raise ValueError("MD-07 totals differ")


def northeast():
    # New Castle is missing major-party candidates in the bulk county file.
    for row in csv.DictReader(fetch("de.csv").open()):
        if row["election_district"] == "Total" or row["office"] not in ("U.S. Senate", "U.S. House"):
            continue
        key = "senate-2018-DE" if row["office"] == "U.S. Senate" else "house-2018-DE-al"
        add(race(key, "de.csv"), county("10", row["county"]), row["party"][:3], int(row["votes"]))

    def town(name):
        return re.sub(r" (town|city|township)$", "", name.lower().replace("'s ", "s "))

    towns = {town(r["NAME"]): r["GEOID"][:5]
             for r in csv.DictReader(fetch("gaz33").open(encoding="latin1"), delimiter="\t")}
    senate_summary = True
    for row in csv.DictReader(fetch("nh.csv").open()):
        office, name = row["office"], row["town"]
        if office == "USS" and name == "TOTALS":
            senate_summary = False
        if name.lower() == "totals" or not row["votes"]:
            continue
        if office == "USS" and senate_summary:
            key = "senate-2016-NH"
            unit = county("33", name)
        elif office in ("Congressional District 1", "Congressional District 2"):
            key = "house-2016-NH-0" + office[-1]
            label = name.split(" - Ward")[0].replace("Wentworth's Location", "Wentworth Location")
            unit = towns[town(label)]
            race(key, "gaz33")
        else:
            continue
        add(race(key, "nh.csv"), unit, {"D": "DEM", "R": "REP"}.get(row["party"]), int(row["votes"]))


def references():
    # Candidate-vote cross-check only. Invalid ballots are excluded. A match
    # does not establish the county attribution, party grouping or certification.
    totals = defaultdict(int)
    for office in ("house", "senate"):
        for row in csv.DictReader(fetch(f"{office}-ref.csv").open()):
            if row["year"] < "2016" or row["stage"] != "GEN" or row["state_po"] == "DC":
                continue
            key = f'{office}-{row["year"]}-{row["state_po"]}'
            if office == "house":
                key += "-" + (row["district"].zfill(2) if int(row["district"]) else "al")
            elif row["special"] == "true":
                key += "-special"
            if not re.fullmatch(r"(?:UNDER|OVER|BLANK|VOID|EXHAUSTED) *(VOTE|BALLOT)?S?", row["candidate"]):
                totals[key] += int(row["candidatevotes"] or 0)
    return totals


def governors():
    data = pyreadr.read_r(str(fetch("gov.Rdata")))["gov_elections_release"]
    for row in data[data.election_year >= 2016].itertuples():
        if row.election_id in ("2018 SD", "2018 AK") or row.fips == "15005":
            continue
        entry = race(f"governor-{int(row.election_year)}-{row.state}", "gov.Rdata")
        triple(entry, str(row.fips).zfill(5), row.democratic_raw_votes, row.republican_raw_votes,
               row.raw_county_vote_totals)


@cache
def county(state, name):
    def normalize(s):
        return re.sub("[^a-z]", "", re.sub(r" (county|parish)$", "", s.lower()))

    matches = [u["id"] for u in UNITS if u["id"].startswith(state)
               and normalize(u["properties"]["name"]) == normalize(name)]
    if not matches and state == "51":
        matches = [u["id"] for u in UNITS if u["id"].startswith(state)
                   and normalize(u["properties"]["name"]) == normalize(name + " city")]
    if len(matches) != 1:
        raise ValueError((state, name))
    return matches[0]


def supplements():
    for row in csv.DictReader(fetch("tn22.csv").open()):
        if row["office"] == "Governor":
            add(race("governor-2022-TN", "tn22.csv"), county("47", row["county"]),
                row["party"][:3].upper(), int(row["votes"]))

    rows = csv.reader(fetch("la23.csv").open(encoding="latin1"))
    parties = [re.search(r"\((\w+)\)$", name)[1] for name in next(rows)[2:]]
    for row in rows:
        unit = county("22", row[1])
        for party, votes in zip(parties, row[2:], strict=True):
            add(race("governor-2023-LA", "la23.csv"), unit, party, int(votes))

    for row in csv.DictReader(fetch("ga20.csv").open()):
        if row["office"] == "U.S. Senate (Special)":
            votes = sum(int(v) for k, v in row.items() if k.endswith("_votes"))
            add(race("senate-2020-GA-special", "ga20.csv"), county("13", row["county"]),
                row["party"][:3].upper(), votes)

    for year in (2022, 2024):
        file = f"ca{year % 100}.xlsx"
        sheet = openpyxl.load_workbook(fetch(file), data_only=True).active
        for name, d, r in list(sheet.values)[2:2 + 58 * 3:3]:
            triple(race(f"senate-{year}-CA-special", file), county("06", name), d, r, d + r)


# Digest only the table text, as the surrounding navigation changes even at a pinned revision.
def county_grid(data):
    doc = BeautifulSoup(data, "html.parser")
    for table in doc.select("table"):
        rows = [[cell.get_text(" ", strip=True) for cell in row.select("th,td")] for row in table.select("tr")]
        if len(rows) > 15 and rows[0] and rows[0][0].startswith(("County", "Locality")):
            return json.dumps(rows).encode()
    raise ValueError("Missing county grid")


def grids():
    for key, name, fips, dem, rep in [
        ("senate-2017-AL-special", "Alabama2017", "01", 3, 1),
        ("senate-2020-AZ-special", "Arizona2020special_", "04", 3, 1),
        ("house-2022-AR-01", "houseAR2022", "05", 3, 1),
        ("senate-2022-AR", "senateArkansas2022", "05", 3, 1),
        ("senate-2022-ID", "senateIdaho2022", "16", 3, 1),
        ("senate-2022-NY", "senateNew_York2022", "36", 1, 3),
        ("governor-2022-AR", "governorArkansas2022", "05", 3, 1),
        ("governor-2022-AZ", "governorArizona2022", "04", 3, 1),
        ("governor-2022-CA", "governorCalifornia2022", "06", 1, 3),
        ("governor-2022-ID", "governorIdaho2022", "16", 3, 1),
        ("governor-2022-MI", "governorMichigan2022", "26", 2, 4),
        ("governor-2022-NV", "governorNevada2022", "32", 1, 3),
        ("governor-2022-NY", "governorNew_York2022", "36", 5, 11),
        ("governor-2024-MO", "governorMissouri2024", "29", 3, 1),
        ("governor-2024-ND", "governorNorth_Dakota2024", "38", 3, 1),
        ("governor-2021-NJ", "New_Jersey2021", "34", 1, 3),
        ("governor-2021-VA", "Virginia2021", "51", 1, 3),
        ("governor-2023-KY", "Kentucky2023", "21", 2, 4),
        ("governor-2023-MS", "Mississippi2023", "28", 3, 1),
        ("governor-2025-NJ", "New_Jersey2025", "34", 1, 3),
        ("governor-2025-VA", "Virginia2025", "51", 3, 1),
    ]:
        file = name + ".html"
        grid = json.loads(fetch(file).read_text())
        for row in grid[3 if key == "governor-2022-NY" else 2:]:
            if row[0].lower().startswith("total"):
                continue
            if key == "house-2022-AR-01" and row[0] != "Phillips":
                continue
            if key == "senate-2022-NY" and row[0] != "Chemung":
                continue
            unit = county(fips, row[0])
            d, r, total = [int(row[i].split()[0].replace(",", "")) for i in (dem, rep, -1)]
            # NY governor columns are the fusion totals for the two nominees.
            other = sum(int(row[i].split()[0].replace(",", "")) for i in range(max(dem, rep) + 2, len(row) - 3, 2))
            if d + r + other != total:
                raise ValueError((key, row))
            triple(race(key, file), unit, d, r, total)


def precincts(file):
    state, year = file[:2].upper(), file[2:6]
    with zipfile.ZipFile(fetch(file)) as archive:
        name, = [n for n in archive.namelist() if n.endswith(".csv") and not n.startswith("__")]
        lines = io.TextIOWrapper(archive.open(name), encoding="utf-8-sig")
        # Exclude unrelated local contests before decoding columns in large state files.
        selected = (line for line in lines if any(s in line for s in ("GOVERNOR", "US HOUSE", "US SENATE")))
        reader = csv.DictReader(selected, fieldnames=next(csv.reader(lines)))
        modes = defaultdict(lambda: defaultdict(int))
        for row in reader:
            office = row["office"]
            if row["stage"] != "GEN":
                continue
            if office in ("GOVERNOR", "GOVERNOR AND LIEUTENANT GOVERNOR") and (year != "2018" or state == "SD"):
                key = f"governor-{year}-{state}"
            elif office == "US HOUSE" and state in ("AK", "HI"):
                district = "al" if state == "AK" else f'{int(row["district"]):02}'
                key = f"house-{year}-{state}-{district}"
            elif state == "TX" and year == "2024" and office == "US HOUSE" and row["district"] == "018":
                # MEDSL flags the Turner/Centonze full term as special. Exclude the vacancy ticket.
                if row["candidate"] not in ("TURNER", "CENTONZE", "DUNCAN", "DURAL"):
                    raise ValueError(row)
                key = "house-2024-TX-18"
            elif office.startswith("US SENATE") and row["special"].upper() == "TRUE":
                key = f"senate-{year}-{state}-special"
            elif office == "US SENATE" and state in ("AK", "HI", "GA"):
                key = f"senate-{year}-{state}"
            else:
                continue
            if row["candidate"].replace(" ", "").upper() in (
                "UNDERVOTES", "OVERVOTES", "BLANKS", "UNDERVOTE", "OVERVOTE", "BLANK", "BLANKVOTES",
                "BLANKBALLOTS", "SPOILED", "TOTALVOTESCAST",
            ):
                continue
            if state == "AK":
                district = row["jurisdiction_name"].split()
                unit = "HD99" if "OVERSEAS" in district else "02-HD" + district[-1].zfill(2)
            else:
                unit = row["county_fips"].split(".")[0].zfill(5)
                if row["county_name"] == "STATE FLOATING":
                    unit = "STATE FLOATING"
            # Never combine a candidate's precinct total with its component modes.
            party = {"DEMOCRAT": "DEM", "REPUBLICAN": "REP"}.get(row["party_simplified"])
            # Correct missing or third-party labels for major-party nominees.
            party = {
                "TIM WALZ": "DEM", "THERESA A LIVINGSTON": "DEM", "BRENDA SIEGEL": "DEM",
                "ESTHER CHARLESTIN": "DEM", "MICHELLE LUJAN GRISHAM": "DEM", "MARK V RONCHETTI": "REP",
            }.get(row["candidate"], party)
            group = (key, unit, party, row["precinct"], row["candidate"], row["party_detailed"])
            votes = float(row["votes"])
            if not votes.is_integer() or votes < 0:
                raise ValueError(row)
            modes[group][row["mode"]] += int(votes)
        for (key, unit, party, *_), counts in modes.items():
            votes = counts["TOTAL"] if "TOTAL" in counts else sum(counts.values())
            add(race(key, file), unit, party, votes)


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    federal()
    alaska()
    hawaii()
    maryland()
    northeast()
    governors()
    supplements()
    grids()
    for name in PINS:
        if name.endswith(".zip"):
            precincts(name)
    output = {"references": references(), "races": RACES, "unassigned": UNASSIGNED}
    (CACHE / "counts.json").write_text(json.dumps(output, sort_keys=True) + "\n")
    print(f"Extracted {len(RACES)} races. Kept {len(UNASSIGNED)} unassigned lines separate.")
