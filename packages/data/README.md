# @models/data

Framework-free TypeScript SDK for [v2 releases](../../pipeline/README.md).
[Dataset](src/dataset.ts) reads a [manifest](src/manifest.ts) once, then
loads Arrow tables and geographies on demand through an injected DataSource.
The reader works in a browser, worker or test. It has no map or React dependency.

For a flat Arrow result, `openArrowTable(bytes)` exposes the full row count
as `total`. Call `read(offset, limit)` with a zero-based offset to page through
rows in source order without converting the entire result to objects.

## Map an election

Serve the generated demo release at `/data/`, with its `manifest.json`
and referenced objects under that directory. Open it once per artifact.

```tsx
import { Dataset, httpSource } from "@models/data";
import { Borders, createShapeSource, Fill, Map } from "@models/map";

const baseUrl = "/data/";
const ds = await Dataset.open(httpSource(baseUrl));
const shapes = createShapeSource({ baseUrl, files: ds.manifest.shapes });
const election = await ds.results("demo", "state");

export default function Model() {
  const projected = election.swing(2);
  return (
    <Map geography="state" shapes={shapes}>
      <Fill values={projected.margins} />
      <Borders level="state" />
    </Map>
  );
}
```

Use the same release URL for shapes and tables. A fixed release URL makes
the scenario reproducible. Set an absolute URL if data lives on another
origin and enable CORS there. `httpSource(url, fetchImpl)` accepts an injected
fetch function. `memorySource({ "manifest.json": json, ...files })` takes
strings or `Uint8Array` contents. Failed reads can be retried.

### Pin an immutable release

Save `ds.manifest.release` to record the exact pipeline snapshot. Pass it as
the optional second argument to `Dataset.open(source, release)` or
`readManifest(source, release)` to request `manifest-<sha256>.json` directly.
The source must retain that manifest and its objects. The reader checks the
declared release ID and fails if the pin is missing or mismatched. This check
assumes a trusted source and does not recompute content hashes.

## Standalone notebook tables

Use `readArrowTable(bytes)` for a flat Arrow IPC file without a geography.
It returns `{ columns, rows, total }` in source order and allows absent or
repeated IDs. Pass a row limit, for example `readArrowTable(bytes, 5)`, to
materialize just a preview while retaining the full row count. Only materialized
values are checked. Supported cells are strings, booleans, finite numbers and
null. Export integers outside the JavaScript safe range as text.

## Tables and geography

- `ds.manifest.tables` lists table IDs, revisions, coverage, provenance,
  licenses and column metadata. `readManifest(source)` validates metadata,
  relative paths and boundary references without loading any tables.
- `ds.table("president-2024-county")` and
  `ds.table("president-2024", "county")` load the same county table.
  Table IDs and available levels depend on the release.
- `table.geography.ids` gives the canonical string IDs in Arrow geography
  order. `table.col(name)` returns a Float64Array in that order. Use
  `table.strings(name)` for IDs and categories and `table.byId(name)` for
  map-ready numeric values. Shape order can differ from geography order.
- Missing numeric cells use NaN and missing strings use null.
  `table.present[i]` is 0 for a missing row and 1 for an existing row,
  including rows with null cells. Keyed values omit missing entries.
- `ds.geography("cd")` returns the district geography with a vintage,
  names, parent state geography and parent index for each district.
  Duplicate IDs, unknown units, broken parent links and gaps in a table
  declared complete are rejected. Treat cached arrays as read-only.

## Election results and scenarios

`ds.results("president-2024", "county")` also accepts
`{ office: "president", year: 2024 }` as its first argument. Count tables
supply `dem`, `rep` and `total`. The result's `margin` array and `margins`
record contain (Democratic votes − Republican votes) / total votes.
Zero turnout yields an unknown margin. Tables with only a `margin` fraction
support display and uniform shifts.

```ts
import { project } from "@models/data";

const forecast = project(election, {
  swings: [{ type: "uniform", margin: 2 }, { type: "turnout", rep: -5 }],
});
```

- `result.swing(2)` shifts each margin two percentage points toward
  Democrats while preserving total and other votes. It clamps at the
  available two-party votes. Turnout changes scale party counts by percent.
  Scenarios apply in order without mutating the base.
- `result.aggregate("state")` sums counts before computing margins. Any
  missing child leaves its state margin unknown. Turnout and aggregation
  require counts.
- `result.marginShift(previous)` compares by ID and returns a Float64Array
  in the current geography order. Different levels or boundary vintages
  require an explicit crosswalk and cannot be joined directly.

## Checks

Run `pnpm --filter @models/data test`, `pnpm --filter @models/data typecheck`
and `pnpm contracts`. Tests use synthetic Arrow files in memory.

Crosswalk application, electoral vote allocation, simulations, formula
evaluation and a separate React hooks entry are future work. See
`6e6b7bc:packages/core/src/` for the earlier election model.
