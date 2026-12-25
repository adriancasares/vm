# apps/components

Run `pnpm stories` from the repo root for the Ladle gallery on port 61000.
The [interactive swing map](http://localhost:61000/?story=ui--interactive-swing-map)
connects the local map and UI packages. Try a keyboard swing adjustment,
change the geography, focus a state, hover a unit or turn borders off.

- [Atlanta](http://localhost:61000/?story=map--atlanta) compares the full urban
  footprint, the I-285 perimeter and central Atlanta. Switch highways, suburban
  labels, neighborhoods and the urban area independently. Hover or tap for
  the underlying county. See [Atlanta data](#atlanta-data).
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

## Atlanta data

[The story](src/map.atlanta.stories.tsx) loads two small local extracts. It
uses the existing county layer and city label layout. The green fill marks
the Census urban area, which includes both the city and its suburbs. This
is a generalized display layer. Neighborhoods and suburbs are selected
label points only. The metro view uses fewer candidates and all three
views skip labels that would overlap. Five Points anchors the Atlanta label.

- [Census extract](src/fixtures/atlanta/census.json) uses the
  [2020 Atlanta urban area](https://www2.census.gov/geo/tiger/TIGER2024/UAC20/)
  (GEOID 03817) and 54 [2024 Gazetteer places](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html).
  The camera fits the original bounds. The drawing simplifies edges by 175 m
  and omits rings smaller than 0.2 km².
- [Overture extract](src/fixtures/atlanta/overture.json) uses
  [Overture Maps Foundation](https://docs.overturemaps.org/attribution/)
  release 2026-12-16.0, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
  This derived extract is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
  It includes 42 neighborhood labels from Divisions and interstates and
  GA-400 from Transportation, simplified by 45 m with ramps omitted.
  I-285 is drawn separately to make the perimeter easy to follow.

To rebuild, run `uv run apps/components/src/fixtures/atlanta/refresh.py`
from the root. Only refresh needs network access. When updating the pinned
Overture release, check for renamed or duplicate places and gaps in I-285
before accepting the new extracts.
