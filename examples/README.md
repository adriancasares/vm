# examples

The [playground](../apps/web/playground/README.md) loads these files as
editable TSX. Its browser tests exercise both.

- [State swing](swingometer/model.tsx) fetches synthetic votes, projects a
  uniform swing, toggles borders and shows the projected margin on hover.
- [Boundary atlas](atlas/model.tsx) displays three US geographies and
  synchronizes its in-frame selector with the host controls.

Planned:

- `swingometer/` — base election + uniform/turnout swing, EV bar
- `shift-map/` — 2024 vs 2020 margin shift with arrows
- `forecast/` — poll average + correlated-error Monte Carlo in a Web Worker
- `cd-war/` — congressional districts, House baseline vs presidential
- `byo-data/` — inline `Record<fips, number>` / fetched CSV, no `@models/data`
- `small-multiples/` — several maps on one page

Keep them short; if an example needs a lot of code, the SDK is missing something.
