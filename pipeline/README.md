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

**Copy only the contents of `pipeline/dist/demo/` for a public playground.**
Keep the fictional state example labeled. The historical build is for local testing.
Its redistribution rights are unverified. Neither command uploads anything.
The demo works in shallow checkouts. The historical build reads pinned Arrow
files from commit `6e6b7bc` via Git and requires that commit locally. Tests
skip the archive integration case when it is unavailable.

Both releases include Albers USA TopoJSON from the checked-in
[component fixtures](../apps/components/public/geo/shapes), with 2024 reporting
units and 119th Congress districts. Geometry file paths are content addressed.
Pass `manifest.shapes` as the `files` option to the map shape source and use the
manifest's directory as the base URL. Geography and table rows follow national
shape order. Partial tables omit unavailable IDs. Each vote table contains
`id`, `dem`, `rep`, `other`, `total` and `margin` (Democratic minus Republican,
divided by total, null for zero total).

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
| Redistricting | Create a new geography vintage, matching IDs, shapes and tables. Even if both plans contain `4807`, reject a direct join across vintages. Load historical data with its own release or use an explicit crosswalk. |

Future crosswalks are separate from the current build. A crosswalk under `crosswalks/` identifies both vintages, source and target
IDs, weight basis and provenance. Check weight sums and uncovered units.
Reaggregate counts before deriving margins and label estimates. Without a
defensible mapping, keep values missing or use a supported coarser level.

## Planned work areas

- `sources/census-shapes/` builds pre-projected Albers USA TopoJSON.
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
