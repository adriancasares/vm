# @models/data

Datasets, geographies, results, and projections. Pure TypeScript: no DOM, no
React, no global `fetch` assumptions. Runs in the iframe, in Web Workers (for
simulations), in Workers (link previews), and in tests.

Optional for artifacts: `map` and `ui` never import it. It's the convenient way
to get values aligned to a geography.

## Owns

- **Catalog**: reads `manifest.json` (v2) from the data CDN; lists tables by
  level and kind; column metadata (description, units, kind, coverage, source,
  license). The explorer and the API's data-describe endpoint read the same catalog.
- **Tables**: Arrow IPC loading (flechette), columns reordered into the
  geography's canonical order, joins by id, `present` masks for missing units.
- **Geography**: levels `state`, `county`, `cd` (later `precinct`); stable ids
  (FIPS strings, `48-07`-style CD ids), names, parent links, postal codes;
  **crosswalks** with weights (county→cd, later precinct→cd) so data moves
  between levels.
- **Results**: `ResultSet` — vote columns aligned to a geography; margin,
  aggregate up, electoral votes (by apportionment, with ME/NE CD splits once
  `cd` exists), seats, tipping point, `flipsFrom`, `marginShift`.
- **Model**: swings (uniform, turnout, later demographic) as a registry of pure
  functions; `project(base, scenario)`; `simulate()` helpers for Monte Carlo
  forecasts (correlated state errors) designed to run in a Web Worker.
- **Expr**: small formula language over aligned columns
  (`pres_2024.margin - pres_2020.margin`) used by `/explore` and artifacts.

## API sketch

```ts
const ds = await Dataset.open(httpSource('https://data.models.app/'));
ds.catalog.tables({ level: 'county' });                 // TableInfo[] with column metadata
const pres = await ds.results({ office: 'president', year: 2024 }, 'county');
pres.margin;                                             // Float64Array, canonical county order
pres.geography.ids;                                      // string[] in the same order
const proj = project(pres, { swings: [{ type: 'uniform', margin: 2 }] });
proj.aggregate('state').electoralVotes();                // { dem, rep, tie, winners }
const acs = await ds.table('acs-2023', 'county');
acs.col('college_pct');                                  // Float64Array
evaluate('pres_2024.margin - pres_2020.margin', { level: 'county' }, ds);

// React convenience lives here too, behind a separate entry, so the core stays framework-free:
import { useResults, useTable } from '@models/data/react';
```

## Rules (carried over from `nov25`)

1. Data access goes through an injected `DataSource` (`httpSource`, `memorySource`).
2. Scenarios are plain JSON: same object is a URL param, API body, or test fixture.
3. Observed and projected results share one type (`ResultSet`).
4. Projection is pure: `(base, scenario) → ResultSet`.
5. Aggregating up marks a parent missing if any child is, rather than undercounting.

## Depends on

Nothing of ours. `@uwdata/flechette` for Arrow. `react` only as a peer for the
`/react` entry.

## Not in scope

Rendering, color scales, fetching anything but `DataSource` reads, data
building (that's `pipeline/`).

## Port from `nov25`

`packages/core/src/*` is most of this: `dataset.ts`, `geography.ts`,
`results.ts`, `scenario.ts`, `source.ts`, `manifest.ts`, tests. Changes:
generalize the manifest from hard-coded vote columns to typed tables; add `cd`
and crosswalks; add catalog metadata.

## Work on it independently

`memorySource` + small fixture manifests; `vitest`. No browser needed.

## Open questions

- Manifest v2 schema details (column `kind` vocabulary; how polls/time series fit).
- Whether `expr` lives here or in its own package.
- How a demographic swing is parameterized (group vote shares × CVAP).
