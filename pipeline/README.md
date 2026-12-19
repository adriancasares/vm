# pipeline

**Today** this workspace contains an [example manifest](fixtures/manifest.ts)
and [offline contract checks](test/contracts.test.ts). Run `pnpm contracts`
from the root. The tests read the TopoJSON and county margins already checked
into `apps/components`. The example Arrow paths describe future outputs.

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

A crosswalk under `crosswalks/` identifies both vintages, source and target
IDs, weight basis and provenance. Check weight sums and uncovered units.
Reaggregate counts before deriving margins and label estimates. Without a
defensible mapping, keep values missing or use a supported coarser level.

## Planned work areas

- `sources/census-shapes/` builds pre-projected Albers USA TopoJSON.
- `sources/medsl/` and `sources/tonmcg/` normalize election returns.
- `validate/` owns release checks. `publish/` assembles releases for the CDN.

## Hard-won data notes (from `6e6b7bc`)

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

## Port from `6e6b7bc`

`pipeline/*.ts` (build-results, build-senate, build-shapes, csv, states, common).
