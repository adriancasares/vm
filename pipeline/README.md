# Local dataset releases

Run these commands at the repository root with Node 22.18+ and pnpm 10.14.

```sh
pnpm --filter @models/pipeline build:demo
pnpm --filter @models/pipeline build
pnpm --filter @models/pipeline typecheck
pnpm --filter @models/pipeline test
```

| Build | Entry point | Output |
| --- | --- | --- |
| `build:demo` | [Demo](sources/demo/index.ts) and [MEDSL](sources/medsl/index.ts) adapters | `pipeline/dist/demo/manifest.json` and its assets. Fictional `demo-state` and real `president-{2016,2020,2024}-county` tables. |
| `build` | [Historical adapter](sources/snapshot/index.ts) | `pipeline/dist/manifest.json` and its assets. Presidential results by state and county for 2008, 2012, 2016, 2020 and 2024. |
| `build:mn` | [Minnesota adapter](sources/minnesota/index.ts) | `pipeline/dist/minnesota/manifest.json` and its assets. Local county results for 59 contests across six general elections, 2016–2026. |
| `build:elections` | [General elections CSV](publish/elections.ts) | A single private input for the app from both national adapters. Run `fetch:backfill` first. |
| `build:districts` | [Election district shapes](sources/election-districts/README.md) | Six national maps and a crosswalk of unchanged voting districts for 2016–2026. |
| `build:backfill` | [2016–2025 adapter](sources/backfill/index.ts) | Local `pipeline/dist/general-2016-2025/manifest.json` and `coverage.json`. Run `fetch:backfill` first. |
| `build:2026` | [Call the Map adapter](sources/callthemap/index.ts) | `pipeline/dist/general-2026/manifest.json` and `coverage.json`. Local provisional tables and a record for every race, including holds. |

**Copy only the contents of `pipeline/dist/demo/` for a public playground.**
Keep the fictional state example labeled. The historical build is for local testing.
Its redistribution rights are unverified. None of these commands uploads anything.
The demo works in shallow checkouts. The historical build reads pinned Arrow
files from commit `6e6b7bc` via Git and requires that commit locally. Tests
skip the archive integration case when it is unavailable.

All releases include Albers USA TopoJSON from the checked-in
[component fixtures](../apps/components/public/geo/shapes), with 2024 reporting
units and 119th Congress districts, built by [census-shapes](sources/census-shapes/README.md).
Each state's detail file serves both county and district detail. Per-state water from
[census-water](sources/census-water/README.md), in `geo/water` beside the
shapes, goes in as `shapes.detail.water`. It is not
a geography and has no vintage. Highways, suburbs and neighborhoods for large metros from
[metro-context](sources/metro-context/README.md), in `geo/metros`, go in as
`shapes.metros` in the same way. They include OpenStreetMap data under the
ODbL, so keep the map's credit line. Geometry file paths are content addressed.
Pass `manifest.shapes` as the `files` option to the map shape source and use the
manifest's directory as the base URL. Geography and table rows follow national
shape order. Partial tables omit unavailable IDs. Each vote table contains
`id`, `dem`, `rep`, `other`, `total` and `margin` (Democratic minus Republican,
divided by total, null for zero total).

## Notebook inputs

The [dataset notebooks](../datasets/README.md) turn the general elections
CSV, the Minnesota build's `minnesota.csv` and the historical build's
`archive.csv` into private tables. The archive CSV includes the uncorrected
Senate series for auditing. The historical map manifest still excludes it.

## General elections CSV

Run `pnpm --filter @models/pipeline fetch:backfill` once, then
`pnpm --filter @models/pipeline build:elections`. This runs both national
adapters against the cached extract and checked-in snapshots. See below to
reproduce each source. The local output is
`pipeline/dist/elections/general-elections-2016-2026.csv` with a checksum
and per-contest source references in `sources.json`. Keep the file private.
It fits the app's 10 MiB upload limit. Leave IDs as strings.

Each counted row describes a contest and a reporting unit. House rows
represent district portions. Distinguish special Senate seats by `seat`.
The `kind` column distinguishes mapped and historical counts, separately
reported ballots, unopposed outcomes without counts, and House votes
without district assignments. Only mapped rows fit the bundled shapes.
Do not add separate votes or unassigned lines to a county. Do not treat
an unopposed seat as zero. Use `contest` to look up provenance and the
original coverage report. The earlier `difference` is the signed difference
from the comparison total, repeated for each row in the contest. For 2026
the status is `unfinished` if any reporting unit is unfinished, otherwise
the source race status. All results remain provisional.

## National 2016–2025 backfill

From the repository root with curl and uv installed, run

```sh
pnpm --filter @models/pipeline fetch:backfill
pnpm --filter @models/pipeline build:backfill
pnpm contracts
```

The [extractor](sources/backfill/extract.py) uses uv's Python 3.12 script
environment. It verifies [85 downloads](sources/backfill/inputs.json) by
SHA-256 and caches them under `pipeline/raw/backfill/`. Allow about 165 MB.
For versioned Wikipedia pages it pins the revision and hashes the extracted
county grid because the surrounding navigation can change. A throttled
download can be resumed by repeating the fetch. Review changed inputs before
updating a pin. The normalized `counts.json` stays local. The build works
offline after extraction and reuses the [public presidential extract](#public-county-results).

The roster checks seat counts before and after reapportionment, the states
holding each statewide election, and special Senate seats. The build rejects
an unexpected unit, a missing statewide unit or a county absent from every
House district. It cannot establish that all parts of a split county are
present. A local table is a research input and may disagree with the
comparison file. See the [tracker](../docs/data-availability.md) before use.

In `coverage.json`, look up a contest such as `house-2024-tx-18`. The
`table` field gives the manifest ID. Check these fields before summing votes.

- `historical` holds returns for earlier Alaska districts and Connecticut
  counties that cannot be mapped to the current shapes. `separate` holds
  non-geographic reporting units. Include each once alongside mapped rows.
- `winner` identifies an unopposed House seat without counts. Its
  `unopposedUnits` come from the source's estimates of district membership.
- `reference` is the comparison sum of candidate votes from MIT Election Lab
  via [Election Data House](https://electiondata.dev/datasets/house-results/)
  or [Senate](https://electiondata.dev/datasets/senate-results/). Exclude
  identified blank, void, overvote, undervote and exhausted entries.
  `difference` is counted votes minus that sum. Null means untested.
  Check the stage, treatment of write-ins and reporting authorities when
  totals differ. The files can share upstream sources.
- Top-level `unassigned` preserves House lines without a usable district.
  They are excluded from all tables and comparisons of county sums.
  Do not allocate a discrepancy to a county.

### When a source is gone

`fetch:backfill` and `fetch:2026` try the original URL first. If it fails or
no longer matches its pin, they restore the pinned bytes from the private R2
bucket `models-raw` and say so. [backup.py](sources/backup.py) reads it with
Wrangler's `personal` login. The restored file must match the same SHA-256,
so a newer version of a source never slips in.

The bucket holds only the eight inputs that had stopped matching by
2026-12-23: the Dataverse governor file, two Connecticut files, three
Electoral Meridian pages and both Call the Map files. Keep it private, since
some of these have no redistribution review. To add a cached file, from `apps/web` run

```sh
pnpm exec wrangler r2 object put models-raw/<sha256> --file <path> --remote --profile personal
```

### Credits and limitations

- Paul Heideman (2026), [U.S. county-level election results, v1.0.0](https://doi.org/10.5281/zenodo.22976553),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The adapter
  groups candidate lines by party and county portion, keeps no-ballot
  outcomes separately and supplements gaps. See the release's `SOURCES.csv`
  for underlying records and restrictions.
- Carlos Algara and Sharif Amlani, [county election returns](https://doi.org/10.7910/DVN/DGUMFI),
  supply earlier governor totals. The adapter also uses [MEDSL](https://github.com/MEDSL),
  [OpenElections](https://github.com/openelections), state election offices,
  Census subdivisions and county grids by Wikipedia contributors
  ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), exact
  revisions in the input list). Review original terms before redistribution.
- The extractor sums precincts by party, prefers a candidate's total over
  component modes, and omits known non-vote rows. Some sources combine
  fusion lines or report only leading nominees. Ranked-choice and runoff
  elections require round-specific review. These party groupings cannot
  identify the winning candidate in every race.

## National 2026 snapshot

Run `pnpm --filter @models/pipeline build:2026` offline from the repository
root. The [source extract](sources/callthemap/2026.jsonl) is an adaptation of
[Call the Map](https://www.callthemap.com/results/data), with counts in part
from [civicAPI](https://civicapi.org/), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Preserve these
credits and identify modifications in any redistribution.

To regenerate both extracts, run `pnpm --filter @models/pipeline fetch:2026`
with Python 3.9+ and curl installed. The [supplement extractor](sources/returns2026/extract.py)
checks [24 source files](sources/returns2026/inputs.json) by SHA-256, caches
them under `pipeline/raw/returns2026/` and writes [county counts](sources/returns2026/counts.jsonl).
Rows contain a unit ID followed by Democratic, Republican and other votes.
The inputs include state election offices, Census county subdivisions,
[Pushbuild](https://github.com/pushbuild/us-2026-election-results) and
[Electoral Meridian](https://electoralmeridian.org/). Their redistribution
review is separate from the national source license.

The [fetcher](sources/callthemap/fetch.ts) verifies both JSON files against
pinned SHA-256 hashes, caches them under `pipeline/raw/callthemap/2026/`
and retains the relevant counts, party labels, source links and reporting
status. The live URLs can change. For a refresh, review the new downloads,
update the pins, regenerate the extract and revise changed tables. Rerun
`build:2026` and `pnpm contracts`, then update the
[coverage tracker](../docs/data-availability.md).

The local build checks the race list and county IDs, then compares party
and overall sums with the candidate file. Each House table uses just the
county portions in that contest. Use `ds.results("house-2026-mn-03", "county")`
or `ds.results("senate-2026-oh-special", "county")`. At-large seats use
`-al` in the district position. D and R votes are summed by party, including
same-party contests where the margin cannot identify a winning candidate.
All other parties count as other. A county file with extra D or R votes
grouped into other fails reconciliation.

The [supplement adapter](sources/returns2026/index.ts) checks existing county
totals before replacing party counts and adds missing county portions from
recorded returns. It preserves five non-county reporting units in
`coverage.json` under `separate`. Include these counts once for contest
totals. Keep them out of county maps. Florida's unopposed 10th district
has an `unopposed` record and a null table ID.

Check `coverage.json` for the source status, number of original units marked
unfinished, sources, original hold, current hold and table ID. Arithmetic
agreement alone cannot establish certification or verify district geometry.
Keep these tables out of the public build until those checks pass.

## Minnesota general elections

Run from the repository root. The first command downloads missing files.
The second command rebuilds entirely from the validated cache.

```sh
pnpm --filter @models/pipeline build:mn
pnpm --filter @models/pipeline build:mn --offline
pnpm --filter @models/pipeline test
```

The [downloader](sources/minnesota/files.ts) reads the
[28 pinned paths and SHA-256 checksums](sources/minnesota/inputs.sha256)
under `https://electionresultsfiles.sos.mn.gov/`. It checks the bytes on
every run and caches them under `pipeline/raw/minnesota/<YYYYMMDD>/`.
Preserve the cache for historical builds. If the state replaces a file,
a clean download will fail until you review the correction, update its pin
and increment affected table revisions. Tests never fetch data. The full
six-cycle test runs when the files are cached.

**Local use only.** The [Secretary of State's 2026 downloads](https://electionresults.sos.mn.gov/Select/MediaFiles/Index?ersElectionId=201)
are labeled unofficial. Certification and redistribution still need review.
Keep the entire Minnesota build out of the public demo.

Using the [state file layout](https://electionresults.sos.mn.gov/Results/MediaFileLayout/Index?erselectionId=201),
the adapter joins county numbers from `Cntytbl.txt` to Minnesota shapes by
name. It reconciles every candidate in `allracesbycounty.txt` to the district
or state totals in `ushouse.txt`, `uspres.txt`, `ussenate.txt` and
`Governor.txt` where applicable. DFL votes count as Democratic, R as
Republican and all remaining lines including write-ins as other.

Each contest has its own partial county table. For example, with the
[SDK](../packages/data/README.md) pointed at this release, call
`ds.results("house-2026-mn-03", "county")` for the votes cast in that
district's portion of each county. The election file defines the portions.
Coloring an entire county does not show their exact boundaries. The bundled
119th Congress shapes cannot stand in for other plans. Use
`senate-2018-mn` and `senate-2018-mn-special` for the two Senate contests.

## Rebuilding and pinning

The [local writer](publish/release.ts) takes a full set of table fragments.
It validates rows, canonicalizes their order, writes Arrow IPC and stores
files under `objects/`. It keeps each `manifest-<release>.json` beside
`manifest.json`, which advances by atomic rename after successful validation.
Use a single writer per output directory. To pin a release, resolve reads of
`manifest.json` to its named copy with the same asset root. Preserve the
directory across refreshes so the writer can compare against earlier releases.
A fresh checkout has no prior history to check.

To add data, write an adapter under `sources/<source>/` that emits a
[TableFragment](sources/contract.ts). Include it alongside existing fragments
in the relevant build entry point. Add a source test for its column and total
checks. Keep the public demo's input list independent of local-only adapters.
Change boundary inputs and vintages together in [readBoundaries](sources/boundaries/index.ts).
The national file stores both states and counties, so changing its bytes
requires refreshing both vintages and their table references.

## Release contract

The producer and reader share [Manifest v2](../packages/data/src/index.ts).
Each immutable release has a manifest, geography tables, data tables and
a shape index matching [ShapeFiles](../packages/map/src/geometry/source.ts).
Paths are relative to the manifest URL. The iframe can use a local HTTP
fixture or a CDN with the same layout. A release selects one boundary
vintage per level. An artifact can pin a release for reproducibility.

1. A source adapter in `sources/<source>/` records upstream source, license,
   retrieval version or checksum, units, coverage and reporting geography.
   Keep downloads in ignored `raw/` and small test inputs beside the adapter.
   Each table adapter emits a [TableFragment](sources/contract.ts) with
   metadata and iterable rows. Keys must match the declared columns. Keep
   missing cells as `null`. Only the release builder chooses file names
   and merges fragments.
2. Write Arrow IPC tables with unique UTF-8 `id` keys. Geography tables
   include `name` and, below state level, `parent` (state FIPS). Match the
   map's exact string IDs. Use two-digit states, five-digit counties or
   `02-HD01`…`02-HD40`, and four-digit congressional GEOIDs such as `4807`.
   State and district aliases are accepted by the map at input time.
3. Validate totals where available, source and license, column kinds, unique
   keys, parent links, and one national shape per geography ID. Detail
   files must agree with national IDs. Tables must match their level **and**
   vintage. Reject unknown or duplicate IDs. Mark partial coverage explicitly
   and preserve missing values. A missing result contributes no known count.
4. Stage content-addressed files and an immutable manifest, check all
   references, then advance the latest pointer. Keep older releases readable.
   Block publication if validation fails or redistribution rights are unknown.

## What changes on refresh

| Input change | Expected output and regression check |
| --- | --- |
| New election or source | Add a table ID and release. Existing table references still resolve. |
| Corrected counts | Increment the table revision, publish a new release and reuse unchanged geography. A pinned older release yields the original counts. |
| Changed upstream columns | Update that adapter and its fixture. Preserve normalized meanings and units or publish a distinct table. Incompatible manifest formats require a new schema version. |
| Redrawn boundaries | Same plan, more accurate shapes. Keep the vintage and set a new `drawing` in [readBoundaries](sources/boundaries/index.ts). IDs, names and parents must not change. Without a new drawing, changed shapes fail as a possible redistricting. |
| Redistricting | Create a new geography vintage, matching IDs, shapes and tables. Even if both plans contain `4807`, reject a direct join across vintages. Load historical data with its own release or use an explicit crosswalk. |

Future crosswalks are separate from the current build. A crosswalk under `crosswalks/` identifies both vintages, source and target
IDs, weight basis and provenance. Check weight sums and uncovered units.
Reaggregate counts before deriving margins and label estimates. Without a
defensible mapping, keep values missing or use a supported coarser level.

## Planned work areas

- Follow the [general election coverage priorities](../docs/data-availability.md)
  and update that page when adding elections or refreshing the MEDSL extract.
- Add explicit rights checks and upload tooling before publishing real results.

## Public county results

[MIT Election Data and Science Lab, County Presidential Election Returns 2000–2024](https://doi.org/10.7910/DVN/VOQCHQ),
Harvard Dataverse V20, CC0-1.0. The [extract](sources/medsl/counts.csv)
keeps Democratic, Republican and total votes per reporting unit from the
[Election Data mirror](https://electiondata.dev/datasets/county-president/).
To reproduce it from the pinned CSV, run from the repository root:

```sh
mkdir -p pipeline/raw
curl -fL https://api.electiondata.dev/v1/county-president@2026-10-26.a942e8daa5/download/county-president.csv -o pipeline/raw/county-president.csv
node pipeline/sources/medsl/extract.mjs pipeline/raw/county-president.csv
```

The extractor checks the file checksum. The adapter uses reported totals
as the denominator and treats the remainder after both major parties as
other votes. Candidate rows do not always sum to that total in 2024.
Kansas City returns are added to Jackson County. Statewide-only ballots,
Alaska district 99 and the zero-count Bedford city row have no county shape.
The source uses former Connecticut counties in all three years, so the nine
planning regions are missing. Only 2024 Alaska House districts match the
map. This leaves 3,144 mapped units in 2024 and 3,104 for comparisons.
These partial tables cannot supply national totals.

## Historical source notes

The presidential adapter checks national totals against the archived snapshot
and reconciles county party counts to each state's reported totals. Maine and
Rhode Island include statewide-only votes in 2012 and 2016. Aggregating those
county rows omits these votes. Use the state table for state totals.
The Senate data is excluded. In particular, the archived 2020 Senate county
table has a negative other count for `35021`, requiring upstream investigation.

Further context from `6e6b7bc` follows.

- County geography is the current (2024) reporting units; earlier years mapped
  onto it (Shannon → Oglala Lakota SD, Bedford city → Bedford County VA,
  Kansas City → Jackson County MO).
- Before 2024, Alaska (old house districts) and Connecticut (former counties)
  are state-level only. CT uses 2022 planning regions (09110–09190). AK's 40
  house districts get ids `02-HD01`…`02-HD40` (source codes collide with real
  borough FIPS).
- DC's eight wards merged into 11001 (source codes collide with DC's FIPS).
- Kalawao HI merged into Maui, where its votes are counted.
- 2008–2016 presidential from MEDSL certified returns (tonmcg's are
  election-night counts, millions short); read from a public mirror, checked
  against national certified totals (±0.2%). MEDSL 2012 puts NY fusion votes
  under "other" — patched from a pinned Wikipedia revision.
- No third-party votes for AK and NY in the source (`other = 0`).
- Senate 2016–2024: state totals from MEDSL statewide; county from
  precinct/county returns; a state keeps county detail only if county sums
  match statewide within 1% (build log lists fallbacks). One race per state
  (regular, else special); races without both D and R omitted; Sanders and King
  count as Democratic.
- Electoral votes depend on apportionment (2000 for 2004–2008, 2010 for
  2012–2020, 2020 for 2024–2028), stored as `ev_{year}` on the state geography.

## Historical source scripts in `6e6b7bc`

`pipeline/*.ts` (build-results, build-senate, build-shapes, csv, states, common).
