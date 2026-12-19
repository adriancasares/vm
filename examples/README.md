# examples

The first planned integration example is a TSX artifact with a state fill,
state borders, a fetched table and a declared parameter. Verify that editing
the code refreshes the iframe, changing the parameter updates the map and
a failed edit leaves the last good render visible.

Each complete example will be a template in the editor ("New from…"),
documentation of idiomatic SDK use, a fixture for `compile` tests, and part of
the runtime release gate's screenshot diff.

Planned:

- `swingometer/` — base election + uniform/turnout swing, EV bar
- `shift-map/` — 2024 vs 2020 margin shift with arrows
- `forecast/` — poll average + correlated-error Monte Carlo in a Web Worker
- `cd-war/` — congressional districts, House baseline vs presidential
- `byo-data/` — inline `Record<fips, number>` / fetched CSV, no `@models/data`
- `small-multiples/` — several maps on one page

Keep them short; if an example needs a lot of code, the SDK is missing something.
