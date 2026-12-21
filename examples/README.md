# examples

The [playground](../apps/web/playground/README.md) loads these files as
editable TSX. Its browser tests exercise all three.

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
