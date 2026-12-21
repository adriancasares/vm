# apps/components

Run `pnpm stories` from the repo root for the Ladle gallery on port 61000.
The [interactive swing map](http://localhost:61000/?story=ui--interactive-swing-map)
connects the local map and UI packages. Try a keyboard swing adjustment,
change the geography, focus a state, hover a unit or turn borders off.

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
