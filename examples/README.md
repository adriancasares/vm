# examples

## The last 44 electoral votes

[Open the notebook](notebooks/blue-wall/election.notebook.md) and
[its interactive map](notebooks/blue-wall/replay.tsx). This scenario uses
the 2024 MEDSL presidential results for all 222 counties in Wisconsin,
Michigan and Pennsylvania. The remaining electoral votes stay fixed at
226 Democratic and 268 Republican, based on the
[National Archives count](https://www.archives.gov/electoral-college/2024).

From the repository root, follow the [CLI setup](../packages/cli/README.md)
and start the local web app. Then run

```sh
cli=./packages/cli/votermodels
model=examples/notebooks/blue-wall
"$cli" run "$model" --env local --verify
"$cli" publish "$model" --env local --target replay --dry-run
"$cli" dev "$model" --env local --allow-run --allow-publish
```

Open the **replay** link for the interactive model, or the notebook link to
inspect the inputs, county join and state totals. Select a county on a map
or use the dropdown below it. Check the presets against these results.

| Scenario | Harris | Trump | States flipped |
| --- | ---: | ---: | --- |
| 2024 result | 226 | 312 | None |
| D +1.5 pp | 251 | 287 | WI, MI |
| D +1.8 pp | 270 | 268 | WI, MI, PA |
| Turnout +20% | 255 | 283 | WI, PA |

The first slider shifts the Democratic minus Republican margin in percentage
points. The second changes turnout proportionally in the five highest-vote
counties per state while keeping vote shares fixed. Try both at once.
Select **2024 result** to reset. These are hypothetical outcomes.

Choose **Publish** to review the files. To open the same review from the
terminal, remove `--dry-run`. Use `--target counties` for just the data or
replace `--target replay` with `--mode reproducible` for the verified notebook.
The default audience is private. To switch to the live site, stop the dev
command and repeat with `--env production`. There is no staging host.

## Texas county swing

Open [the weighting notebook](notebooks/texas-swing/weights.notebook.md)
with [its map](notebooks/texas-swing/swing.tsx) in the same directory.
Start the [local web app](../apps/web/README.md), then run from the repo root

```sh
pnpm --filter @models/cli compile
MODELS_ORIGIN=http://localhost:2700 ./packages/cli/votermodels dev examples/notebooks/texas-swing --allow-run --allow-publish
```

Open the notebook link and choose **Verify**. The CLI fetches the three
pinned tables, runs the SQL locally and repeats it in a clean directory.
Change **Weight by** from **Equal counties** (R +3.22 pp) to **2016 votes**
(D +2.86 pp). Choose **Publish** on the notebook, the **swing** map or
the **counties** table to review exactly what the web app will receive.

The notebook compares
all 254 Texas counties from 2016 to 2020. Changing just the weights reverses
the average swing. Inspect the contribution of each county, then try leaving
one out. This is a SQL reference calculation for evaluating model outputs.

To check it offline from the repo root, save the Arrow downloads for
`USCounty2024@1`, `USPres2016Co@1` and `USPres2020Co@1` as `units.arrow`,
`votes16.arrow` and `votes20.arrow` in the same temporary directory.
Run the [CLI](../packages/cli/README.md) with `dir` set to that directory.

```sh
node packages/cli/src/main.ts run examples/notebooks/texas-swing/weights.notebook.md \
  --input units="$dir/units.arrow" --input votes16="$dir/votes16.arrow" \
  --input votes20="$dir/votes20.arrow" --out "$dir/results" --check
```

## County swing clusters

[Open the notebook source](notebooks/county-clusters/clusters.notebook.md)
or choose **Try county clustering** in the notebook library. Follow the
[guide](../docs/notebooks.md) to run the SQL and Python files on your
device and preview the TSX map in the browser.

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

### State and congressional district views

Run `pnpm --filter @models/pipeline build:districts` before starting the
app to add the [six election maps](../pipeline/sources/election-districts/README.md).
In **Compare → Geography**, choose **State** or **Congressional district**.
Click a state or district to pin the party counts. **States** and **Districts**
let you search the full results table.

State totals include separate ballots. Switching to State clears any
individual House seat filter to aggregate all districts. The model shows
reported votes for states with missing House counts, marks them partial
and withholds swing. District maps show each election on its own plan.
Swing uses the second plan and excludes states redrawn between elections.

At-large districts can use statewide results directly. For other districts,
**Estimate district results** is off by default. It applies the proportions
of House turnout within each county to each party's votes in a non-House
race. Odd years use the preceding House election. This assumes the same
party mix on both sides of a split county and can miss within-county
variation. Missing weights or separate ballots can prevent allocation.
The model flags estimates and never redistributes House returns.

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
  district lines over state outlines, zooms by state or metro area and labels
  districts on hover.

Planned:

- `swingometer/` — base election + uniform/turnout swing, EV bar
- `shift-map/` — 2024 vs 2020 margin shift with arrows
- `forecast/` — poll average + correlated-error Monte Carlo in a Web Worker
- `cd-war/` — congressional districts, House baseline vs presidential
- `byo-data/` — inline `Record<fips, number>` / fetched CSV, no `@models/data`
- `small-multiples/` — several maps on one page

Keep them short; if an example needs a lot of code, the SDK is missing something.
