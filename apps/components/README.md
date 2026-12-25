# apps/components

Run `pnpm stories` from the repo root for the Ladle gallery on port 61000.
The [interactive swing map](http://localhost:61000/?story=ui--interactive-swing-map)
connects the local map and UI packages. Try a keyboard swing adjustment,
change the geography, focus a state, hover a unit or turn borders off.

- [Free navigation](http://localhost:61000/?story=map--free-navigation)
  opens in Atlanta. Drag, scroll or pinch anywhere on the US map. Point at a
  metro's name to see its detail, or click to hold it. With the
  map focused, use arrow keys to pan, + and − to zoom, and Home for the US.
  Try a city close-up and toggle county names to see how labels compete for space.
- [Atlanta](http://localhost:61000/?story=map--atlanta) compares the full urban
  footprint, the I-285 perimeter and central Atlanta. Switch highways, suburban
  labels, neighborhoods and the urban area independently. Hover or tap for
  the underlying county. See [Metro data](#metro-data).
- [Map stories](src/map.stories.tsx) cover states, counties, congressional
  districts, focus, regional overrides and input formats.
- [Pane](http://localhost:61000/?story=ui--pane) starts with the map in
  the middle. Drag any tab or open the arrow beside the tabs to choose
  Left, Middle, Right, Bottom or Picture-in-picture. Try grouping Notes
  with Map, then dragging Notes before Map to reorder the tabs.
- [Split panes](http://localhost:61000/?story=ui--split-panes) starts
  with Scenario, Closest states and Notes together on the right on desktop.
- [Typography](http://localhost:61000/?story=ui--typography) lets you pair fonts for headlines, body, controls and data in a fictional electoral vote scenario.
- [County search](http://localhost:61000/?story=ui--county-search) filters a virtualized list by name, state or FIPS code.
- [Layer controls](http://localhost:61000/?story=ui--layer-controls) previews rich palette options and the switch, checkbox and button variants of Toggle.
- [UI stories](src/ui.stories.tsx) cover parameter controls, majority bars
  and an interactive map with a legend and tooltip. There is no host, so
  parameters use local state.
- Keep new stories in separate files under `src/`. Use plain values to keep
  the gallery independent of data builds and the sandbox.

The TopoJSON files in `public/geo/shapes` are from commit `6e6b7bc`.
Margins in `src/fixtures` are rounded examples. District values are synthetic
or approximate as marked in the stories. Pipeline contract tests also read
the shapes and county margins. Run `pnpm contracts` after fixture changes.

Run `pnpm --filter @models/components typecheck` and
`pnpm --filter @models/components build` to verify changes.

## Navigation performance

`pnpm --filter @models/components perf` builds the gallery, repeats the same
drags, zooms and pinches in [Free navigation](src/map.free.stories.tsx), and
fails when a gesture goes over its [limits](perf/navigation.mjs). It needs
Google Chrome. Close other heavy work first, and don't run two at once.

| Option | Use |
| --- | --- |
| `--renderer svg` | Measure one renderer |
| `--cpu 4` | Slow the CPU down to stand in for weaker hardware |
| `--phone` | Use a phone-sized screen |
| `--tour` | Pan through the Northeast, Southern California, Hawaii and the Great Plains, there and back, with every area's detail on |
| `--query metros=off` | Pass options to the story, to compare on hover (the default), `metros=always` or none |
| `--gesture 'point at names'` | Run one gesture |
| `--counts` | Check only amounts of work, without timings or a GPU. CI runs this. |
| `--no-build` | Reuse the last build |
| `--report` | Print results without failing |

`p95` and `worst` are milliseconds per frame, with the display's frame cap off.
A 60 fps display allows 16.7. `main` and `gpu` are the average work per frame on
each thread. `areas` counts metro downloads, so the first pass of a tour is cold
and the second is warm. `settle` is the wait from the last wheel notch until the map stops.

## Metro data

[Free navigation](src/map.free.stories.tsx) draws `<MetroDetail>` over the
standard 2024 county map. The 161 areas are in `public/geo/metros`, built by
[metro-context](../../pipeline/sources/metro-context/README.md). The panel
switches when detail shows, the urban style, names, base colors and renderer. Each
also reads from the address: `renderer`, `metros` (`hover`, `always`, `off`),
`base` (`margins`, `plain`), `urban` (`outline`, `fill`, `off`), `density` and
`tilt`.

The [fixed Atlanta story](src/map.atlanta.stories.tsx) keeps the pilot's curated
choices and three frames. It uses the Atlanta extract below. The other three
extracts were the pilot for the generated files and no story uses them now.

| Metro | 2020 urban area ID | Suburbs | Neighborhoods | Highlighted highways |
| --- | --- | --- | --- | --- |
| Atlanta | 03817 | 54 | 42 | I-285 |
| Dallas–Fort Worth | 22042 | 58 | 17 | I-635, I-820 |
| Los Angeles | 51445 | 99 | 238 | I-405 |
| St. Louis | 77770 | 58 | 77 | I-270, I-255 |

- Each `census.json` uses the [2020 urban areas](https://www2.census.gov/geo/tiger/TIGER2024/UAC20/)
  and [2024 Gazetteer places](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html).
  The camera fits the original bounds. The drawing simplifies edges by 175 m
  and omits rings smaller than 0.2 km². Outside Atlanta, suburbs are incorporated
  places with a Gazetteer point inside the urban area, ordered by
  [2024 population estimates](https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/cities/totals/)
  with a minimum of 5,000 residents.
- Each `overture.json` uses [Overture Maps Foundation](https://docs.overturemaps.org/attribution/)
  release 2026-12-16.0, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
  These derived extracts are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
  Divisions supplies city anchors and neighborhood names. Atlanta uses Five
  Points and a curated list. Other metros use named neighborhoods with
  Wikidata IDs inside the urban area, so coverage varies. Transportation
  supplies interstates and selected major routes, simplified by 45 m with
  ramps omitted. Road coverage ends near each urban area.

Run `uv run apps/components/src/fixtures/metros/refresh.py` from the root to
refresh all four or append a slug such as `st-louis` to refresh one. Only
refresh needs network access. To add a metro, add its urban area ID, locality
and routes to `METROS` in [refresh.py](src/fixtures/metros/refresh.py), generate
the two extracts and register them in [index.ts](src/fixtures/metros/index.ts).
Check the center, label choices and highway continuity in the story.
