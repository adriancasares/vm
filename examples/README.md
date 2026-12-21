# examples

## Election swing

Open **New artifact → Election swing** in the [app](../apps/web/README.md#editor-and-viewer).
The [model](elections/model.tsx) uses the app sandbox's table reader. Build
the [general elections CSV](../pipeline/README.md#general-elections-csv)
before starting the local app for automatic access to all four offices.
A compatible file selected under **My input** overrides the local series.
Without either input, the model labels the public presidential sample.

In **Compare**, choose each office, year and optional race independently.
Choose Governor for odd years. Use **From** and **To** to inspect each side,
including disjoint contests. **Swing** subtracts the first Democratic minus
Republican margin from the second, in percentage points. Each denominator
includes all reported votes. All districts sums House votes within each
county first. The Senate default uses the regular race when both seats are
on the ballot. Individual races include district portions and special seats.

Matching uses reporting IDs. Missing counts, zero totals, unassigned House
votes, unopposed outcomes without counts and known split portions across
different contests leave swing blank. **Counties** keeps both sides and
historical units that lack map shapes. **Coverage** explains the
[provisional results](../docs/data-availability.md).

## Playground examples

The [playground](../apps/web/playground/README.md) loads these files as
editable TSX.

- [State swing](swingometer/model.tsx) fetches synthetic votes, projects a
  uniform swing, toggles borders and shows the projected margin on hover.
- [County swing](counties/model.tsx) compares 2016, 2020 and 2024 presidential
  margins and every pairwise change. It keys `marginShift` by reporting ID so
  state detail can use a different shape order. See [data coverage](../pipeline/README.md#public-county-results).
- [Boundary atlas](atlas/model.tsx) displays three US geographies and
  synchronizes its in-frame selector with the host controls.
- [Congressional districts](districts/model.tsx) draws 119th Congress
  district lines over state outlines, zooms by state and labels districts on hover.

Planned:

- `swingometer/` — base election + uniform/turnout swing, EV bar
- `shift-map/` — 2024 vs 2020 margin shift with arrows
- `forecast/` — poll average + correlated-error Monte Carlo in a Web Worker
- `cd-war/` — congressional districts, House baseline vs presidential
- `byo-data/` — inline `Record<fips, number>` / fetched CSV, no `@models/data`
- `small-multiples/` — several maps on one page

Keep them short; if an example needs a lot of code, the SDK is missing something.
