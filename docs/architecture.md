# Architecture

An interactive site for past election results and forecasting: load a past
election, apply swings (generic ballot, turnout, demographic), and compare
trends over time. Rendering is one consumer of a headless core; the same core
powers a CLI, an API, or notebook-style use.

```
┌──────────────────────────────────────────────────────────┐
│  Frontends: web (React + deck.gl) · CLI · API · notebook │  render / print
├──────────────────────────────────────────────────────────┤
│  @models/core — datasets, geography, scenarios, results  │  pure TS, no DOM
├──────────────────────────────────────────────────────────┤
│  Data format — manifest.json + Arrow IPC files           │  language-neutral
└──────────────────────────────────────────────────────────┘
        ▲
        │ writes
   pipeline/  fetch → normalize → validate → write
```

## Repo layout

```
docs/          design docs (this file, frontend-plan.md)
packages/
  core/        Dataset, Geography, ResultSet, Scenario, model  — no DOM deps
  web/         React + deck.gl app (geometry loading/cache lives in web/src/map for now)
  cli/         (planned) thin Node wrapper around core
pipeline/      data build scripts → data/
data/          generated output (`pnpm data`): manifest.json, *.arrow, geo/shapes/*.topojson
```

## Data format (the real contract)

`data/manifest.json` describes everything; tables are Arrow IPC files, readable
from JS (flechette), Python (pyarrow/polars), R, DuckDB, Rust.

- **Geographies** are levels (`state`, `county`, later `cd`, `precinct`). Each has
  a table with a stable `id` (FIPS string), `name`, and `parent` id. Row order
  of the geography table is the **canonical index**: every array in core is
  aligned to it, so `dem[i]` and the map's `colors[i*4]` refer to the same unit.
- **Results** are tables keyed by `id` with vote columns (`dem`, `rep`, `other`,
  `total`). Loaders reorder by id into canonical order, so files need not be
  pre-sorted.
- **Coverage** is explicit: a result entry lists which levels exist and notes
  where units are non-standard (e.g. Alaska reports by state house district,
  Connecticut by planning region).

Data files are content-addressable and served with `Cache-Control: immutable`
plus brotli from a CDN.

## Core API

```ts
const ds = await Dataset.open(fsSource('./data'));      // or httpSource(url)
const base = await ds.results({ office: 'president', year: 2024 }, 'county');
const result = await ds.run({
  base: { office: 'president', year: 2024 },
  swings: [{ type: 'uniform', margin: 2 }],
});
result.aggregate('state').electoralVotes();               // { dem, rep }
```

Rules:

1. **No DOM, React, or global `fetch` assumptions.** Data access goes through
   an injected `DataSource`; Node-only helpers live in `@models/core/node`.
2. **Scenarios are plain JSON.** The same object is a URL hash, a CLI input
   file, an API body, or a test fixture.
3. **Observed and projected results share one type (`ResultSet`).** Anything
   that renders actual 2024 renders a projection.
4. **The model is pure.** `(base, scenario) → ResultSet`; each swing type is a
   small function in a registry.

## Elections, coverage and electoral votes

- Elections: presidential 2008–2024. The county geography is the current
  (2024) set of reporting units; earlier years are mapped onto it (Shannon →
  Oglala Lakota SD, Bedford city → Bedford County VA, Kansas City → Jackson
  County MO). Before 2024, Alaska (old house districts) and Connecticut
  (former counties) are state-level only.
- Senate 2016–2024 (`pipeline/build-senate.ts`): state totals from MEDSL's
  certified statewide file, county results from MEDSL precinct/county returns.
  A state keeps county detail only if its county sums match the statewide
  totals within 1%; the build log lists every state that falls back, and why.
  One race per state (regular, else special); races without both a Democrat
  and a Republican are omitted; Sanders and King count as Democratic. States
  with no race are missing, so cross-office comparisons gray them out.
- Any two elections share the county geography, so any pair can be compared
  (`marginShift`, `flipsFrom`), including across offices once other offices
  are added. The web app's "Compare with" picker (`vs=` in the URL) chooses
  the election swing arrows and flips are measured against.
- `ResultSet.present` marks units without data (margin `NaN`). Aggregating up
  marks a parent missing if any child is, rather than undercounting.
- Electoral votes depend on the census apportionment: each results entry has
  `apportionment` (2000 for 2004–2008, 2010 for 2012–2020, 2020 for 2024–2028), which selects the
  state geography's `ev_{year}` column.
- `ResultSet.flipsFrom(base)` gives per-unit winner changes; `Dataset.previous()`
  finds the comparison election.

## Known simplifications (v0)

- Presidential 2008–2024 and Senate 2016–2024; no House yet.
- Maine and Nebraska electoral votes are allocated winner-take-all (no
  congressional-district split yet). For 2024 this yields the correct
  312–226 total by coincidence: ME-2 and NE-2 cancel.
- County-equivalent units are mostly taken as published. Connecticut uses its
  2022 planning regions (09110–09190). DC's eight wards are merged into one
  unit (11001), because the source gives them fake codes that collide with
  DC's real FIPS. Alaska's 40 state house districts get ids `02-HD01`…`02-HD40`
  rather than the source's 02001–02040, which collide with real borough FIPS;
  these units have `kind: "ak_house_district"` and will not match county
  shapes. A crosswalk to a stable geography is needed before multi-year
  comparisons.
- The source has no third-party votes for Alaska and New York (`other = 0`),
  so their margins are computed over the two-party total.
- Shapes come from Census 2024 cartographic boundary files
  (`pipeline/build-shapes.ts`), pre-projected to Albers USA. Kalawao, HI is
  merged into Maui, where its votes are counted. The build fails unless every
  results unit has exactly one shape.
- 2020 and 2024 come from the community-maintained
  `tonmcg/US_County_Level_Election_Results_08-24` dataset. 2008–2016 come from
  MEDSL's certified county returns (tonmcg's files for those years are
  election-night counts, millions of votes short). MEDSL's Dataverse download
  requires a guestbook form, so the pipeline reads a public mirror and checks
  national totals against certified counts (±0.2%). MEDSL 2012 puts New York
  fusion-line votes under "other"; those counties are patched from a pinned
  Wikipedia revision. Moving 2020/2024 to MEDSL too would give one source.
