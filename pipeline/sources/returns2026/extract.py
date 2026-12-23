"""Fetch and normalize supporting returns for gaps in the 2026 national extract.

Python 3 standard library and curl. No vote count is inferred from a difference.
"""
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from backup import download

CACHE = HERE.parents[1] / "raw" / "returns2026"
PINS = json.loads((HERE / "inputs.json").read_text())
BASE = {r["id"]: r for r in map(json.loads, (HERE.parent / "callthemap/2026.jsonl").read_text().splitlines())}
SHAPES = HERE.parents[2] / "apps/components/public/geo/shapes/national.topojson"
COUNTIES = {(g["id"][:2], g["properties"]["name"].lower()): g["id"]
            for g in json.loads(SHAPES.read_text())["objects"]["counties"]["geometries"]}


def fetch(name):
    url, digest = PINS[name]
    file = CACHE / digest
    if file.exists():
        data = file.read_bytes()
    else:
        data = download(url, digest, timeout=60, retries=2)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Changed input for {name}: {url}")
    if not file.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
    return data


def county(state, name):
    return COUNTIES[state, name.lower()]


def towns(state):
    # Census county subdivisions give each town's parent FIPS, including CT planning regions.
    rows = csv.DictReader(io.StringIO(fetch("gaz" + state).decode()), delimiter="\t")
    return {re.sub(" (city|town)$", "", r["NAME"]): r["GEOID"][:5] for r in rows}


class Returns:
    def __init__(self, *inputs):
        self.sources = [PINS[key][0] for key in inputs]
        self.counts = defaultdict(lambda: [0, 0, 0])

    def add(self, unit, party, n):
        if not re.fullmatch(r"\d+", str(n)):
            raise ValueError(f"Invalid votes for {unit}: {n}")
        index = 0 if party in ("D", "DEM") else 1 if party in ("R", "REP") else 2
        self.counts[unit][index] += int(n)

    def export(self):
        rows = [[k, *v] for k, v in sorted(self.counts.items()) if k not in ("Federal", "HD99")]
        separate = [[k, *v] for k, v in self.counts.items() if k in ("Federal", "HD99")]
        return {"sources": self.sources, "rows": rows, "separate": separate}


def enhanced(result, unit, item):
    if sum(x["voteCount"] for x in item["ballotOptions"]) != item["voteTotal"]:
        raise ValueError(f"Inconsistent results for {unit}")
    for x in item["ballotOptions"]:
        result.add(unit, x["party"]["abbreviation"], x["voteCount"])


def localities():
    ri = towns("44")
    for race in ("GOV-AZ", "VA-07", "RI-01", "RI-02", "SEN-RI", "GOV-RI"):
        state = race[-2:] if race.startswith(("GOV", "SEN")) else race[:2]
        result = Returns(race, "gaz44") if state == "RI" else Returns(race)
        for item in json.loads(fetch(race))["ballotItemWithBreakdown"]["breakdownResults"]:
            name = item["locality"]["name"][0]["text"]
            if state == "RI":
                unit = "Federal" if name == "Federal" else ri[name]
            else:
                unit = county({"AZ": "04", "VA": "51"}[state], name)
            enhanced(result, unit, item)
        yield race, result

    result = Returns("monroe")
    item, = [x for x in json.loads(fetch("monroe"))["ballotItems"]
             if x["name"][0]["text"] == "Representative in Congress 6th District"]
    enhanced(result, "26115", item["summaryResults"] | {"voteTotal": item["voteTotal"]})
    yield "MI-06", result


def alaska():
    races = {"U.S. Senator": "SEN-AK", "U.S. Representative": "AK-AL",
             "Governor / Lieutenant Governor": "GOV-AK"}
    results = {key: Returns("ak") for key in races.values()}
    for row in csv.DictReader(io.StringIO(fetch("ak").decode("latin1"))):
        race = races.get(row["Contest_title"])
        if not race:
            continue
        # Absentee, early and question ballots use "District N" instead of NN-PPP.
        match = re.match(r"^(?:District |HD)?(\d+)(?:-| )", row["Precinct_name"])
        if not match:
            raise ValueError(row["Precinct_name"])
        hd = int(match[1])
        unit = "HD99" if hd == 99 else f"02-HD{hd:02d}"
        results[race].add(unit, row["Party_Code"].split("/")[0], row["total_votes"])
    yield from results.items()


def connecticut():
    regions = towns("09")
    names = json.loads(fetch("ct-names"))["townIds"]
    votes = json.loads(fetch("ct-votes"))
    # Both 43574 and 44397 are ballot lines for George Patrick Austin.
    for race, office, parties in [
        ("CT-02", "19667", {"43495": "D", "43574": "R", "44397": "R", "44490": "O"}),
        ("CT-03", "19668", {"43514": "D", "43575": "R", "44255": "O", "44491": "O"}),
    ]:
        result = Returns("ct-names", "ct-votes", "gaz09")
        for town, contests in votes.items():
            for line in contests.get(office, []):
                (candidate, record), = line.items()
                result.add(regions[names[town]], parties[candidate], record["V"])
        yield race, result


def state_files():
    result = Returns("SEN-MT")
    for row in json.loads(fetch("SEN-MT"))["d"]:
        result.add(county("30", row["CountyName"] + " County"), row["PartyCode"], row["calcCandidateVotes"])
    yield "SEN-MT", result

    result = Returns("IN-04")
    regions = json.loads(fetch("IN-04"))["Root"]["OfficeCategory"]["Regions"]["Region"]
    district, = [r for r in regions if r["MAP_JURISDICTION_NAME"] == "4"]
    for row in district["Races"]["Race"]:
        for candidate in row["Candidates"]["Candidate"]:
            result.add(row["Jurisdiction"]["FIPS"], candidate["PARTY_ABBREV"], candidate["TOTAL_VOTES"])
    yield "IN-04", result

    result = Returns("NC-01")
    with zipfile.ZipFile(io.BytesIO(fetch("NC-01"))) as z:
        text = z.read("results_pct_20261103.txt").decode("latin1")
    for row in csv.DictReader(io.StringIO(text), delimiter="\t"):
        if row["Contest Name"] == "US HOUSE OF REPRESENTATIVES DISTRICT 01":
            result.add(county("37", row["County"] + " County"), row["Choice Party"], row["Total Votes"])
    yield "NC-01", result

    for race in ("LA-01", "LA-03", "LA-04"):
        result = Returns(race)
        rows = csv.reader(io.StringIO(fetch(race).decode("latin1")))
        parties = [re.search(r"\((\w+)\)$", name)[1] for name in next(rows)[4:]]
        for row in rows:
            if len(row) != len(parties) + 4:
                raise ValueError("Unexpected Louisiana columns")
            for party, votes in zip(parties, row[4:]):
                result.add(county("22", row[1] + " Parish"), party, votes)
        yield race, result


def missing_parts():
    # Only take the missing portion from the earlier feed. Keep the national
    # snapshot's other counties and require exact district and party agreement.
    for race, name, unit, contest in [
        ("CO-07", "Weld", "08123", "Representative to the 120th United States Congress - District 7"),
        ("FL-02", "Lafayette", "12067", "Representative in Congress, District 2 District 002"),
        ("TX-10", "Bastrop", "48021", "U. S. REPRESENTATIVE DISTRICT 10"),
    ]:
        result = Returns(race)
        for row in csv.DictReader(io.StringIO(fetch(race).decode())):
            if row["level"] == "county" and row["county"] == name and row["contest"] == contest:
                result.add(unit, row["party"], row["votes"])
        yield race, result

    for race, unit in [("MI-02", "26139"), ("NV-04", "32001"), ("TN-06", "47143")]:
        result = Returns(race)
        html = fetch(race).decode()
        block = html.split(f'href="/races/{race.lower()}/">U.S. House:')[1].split("</article>")[0]
        people = re.findall(r'contest-name"><span class="mark mark-(\w)".*?<span class="sub">([\d,]+)</span>', block, re.S)
        if len(people) != 4 or "more candidates" in block:
            raise ValueError("Missing county candidates for " + race)
        for party, n in people:
            result.add(unit, party.upper(), n.replace(",", ""))
        yield race, result


if __name__ == "__main__":
    results = {}
    for reader in (localities, alaska, connecticut, state_files, missing_parts):
        for race, result in reader():
            if not result.counts or race in results or race not in BASE:
                raise ValueError("Empty, unknown or duplicate contest " + race)
            results[race] = result.export()
    (HERE / "counts.jsonl").write_text("".join(
        json.dumps({"id": k, **v}, separators=(",", ":")) + "\n" for k, v in sorted(results.items())
    ))
