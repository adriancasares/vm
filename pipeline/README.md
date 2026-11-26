# pipeline

Builds the data CDN: fetch → normalize → validate → write Arrow + manifest →
content-hash → upload. The product's real advantage is here.

## Shape

```
pipeline/
  sources/       one module per source, each emits tables + a manifest fragment
    census-shapes/   cartographic boundaries → pre-projected Albers USA TopoJSON
    medsl/           county pres 2000–2024, Senate precinct/county, statewide totals
    tonmcg/          2020/2024 county pres
    acs/             demographics (planned)
    polls/           (planned)
    2026/            midterm House/Senate/governor once certified
  crosswalks/    county↔cd, precinct↔cd weights (population/area)
  validate/      totals vs certified, coverage, every unit has exactly one shape
  publish        hash files, merge manifest, upload to R2
  raw/           downloads (gitignored; still on disk from nov25)
```

Output contract: `manifest.json` (v2, typed tables with column metadata:
description, units, kind, coverage, source, license) + Arrow IPC tables keyed by
geography id + TopoJSON shapes. Files are content-addressed and served
`immutable` with brotli. Readers: `@models/data` in JS, also pyarrow/polars/DuckDB.

## Hard-won data notes (from `nov25`)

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

## Port from `nov25`

`pipeline/*.ts` (build-results, build-senate, build-shapes, csv, states, common).

## Open questions

- Moving 2020/2024 to MEDSL for one consistent source.
- Data versioning (`president-2024@^1`) mirroring runtime versioning.
