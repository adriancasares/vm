# @models/map

See the [implemented exports](src/index.ts), [working stories](../../apps/components/src/map.stories.tsx)
and [status](#status) before using the design examples below.

Map components: geometry + rendering. React + deck.gl. Knows nothing about
`@models/data` — it takes plain values keyed to geometry ids.

## Owns

- **Components**: `<Map>`, layer components (`<Fill>`, `<Borders>`,
  `<Labels>`, `<Cities>`, `<MetroDetail>`, `<Arrows>` (shift arrows), `<Points>`), region scopes
  (`<Region>`, `<State>`, `<District>`, `<County>`, `<Focused>`); hover/click
  events with unit ids.
- **Geometry**: loads TopoJSON shapes per level from the data CDN
  (`geography="county"`), or accepts custom topojson (`geography={topo}`).
  Decode + triangulate in a Web Worker; byte-capped LRU cache shared across map
  instances (~50 MB desktop, ~20 MB mobile); national file + per-state detail on
  drill-down; hover prefetch.
- **Camera & focus**: `focus="TX"` on `<Map>` (controlled or uncontrolled, so
  it can come from `useParam`) fits the camera, dims other states
  (`dimOthers`, on by default) and drives `<Focused>`. Animated transitions;
  respects `prefers-reduced-motion`.
- **Water**: when zoomed to a state or metro, `<Map>` draws coastal bays,
  estuaries and channels in the background color. The US shapes leave inland
  lakes and rivers filled. The national view adds no water detail.
  Use `water={false}` to disable the overlay. Shapes without `water` detail
  files draw none.
- **Metro views**: `focus="new-york"` frames one of the fixed `METROS` (dense
  areas such as New York, Los Angeles, Dallas–Fort Worth and Washington) and
  loads detail for every state the frame overlaps. `onFocusChange` reports the
  metro id; clicking a unit keeps the view, clicking outside goes national.
  Each metro is anchored on `US_CITIES` with a margin, in projected meters.
  Pass `metroBounds={[653000, 503000, 663000, 513000]}` with `focus="chicago"`
  to fit a 10 km close-up. The box uses projected meters in
  `[west, south, east, north]` order. It drives the camera and the set of
  states loaded for detail. Omit it to restore the preset. It has no effect
  at state or national focus. State lines still use the national file.
- **Values**: normalize what users pass into one aligned buffer, cached by identity:
  - `Record<id, number>` — easiest for agents and hand-written data
  - `Map<id, number>`
  - `(id) => number`
  - typed array already in the geometry's order (fast path; order exposed as `useGeometry().ids`)
  - states accept FIPS or postal codes (`'48'` or `'TX'`)
- **Palettes**: colors only. Each hue (`dem`, `rep`, `ind`, `lib`, `grn`, or
  any custom key) has four stops, `tilt` → `lean` → `likely` → `solid`, plus a
  shared `neutral` (toss-up) and `missing`. Positions between stops are OKLab
  blends, so a hue is a continuous band (`palette.at('dem', t)`, t ∈ [0, 1]).
  `definePalette({...})` for custom ones; precomputed 256-entry LUTs per hue.
  A palette never knows what a margin is.
- **Scales**: map values onto a palette's bands (`partisan` margin scale,
  sequential, diverging, categorical). Exported as plain `{ domain, colors }`
  objects so `ui` legends can accept them structurally without importing this
  package.

## API sketch

```tsx
<Map geography="county" focus="TX" onHover={u => setHovered(u?.id)}>
  <Fill values={margins} scale="partisan" missing="#ddd" />
  <Borders level="county" width={0.5} minZoom={6} />
  <Borders level="state" width={1.5} />
  <Labels level="state" />
  <Arrows values={shift} />
</Map>
```

## Regions and scoping

Layer components draw everywhere by default. Wrapping them in a region limits
them to that region's units, so per-state customization uses the same
vocabulary as the national map:

```tsx
<Map geography="state" focus={focus} onFocusChange={setFocus}>
  <Fill values={senateMargins} scale="partisan" missing="#eee" />
  <Borders level="state" />

  <State id="GA">
    <Fill values={gaRunoff} scale="partisan" pattern="hatch" />
    <Labels text="Runoff" />
  </State>

  <State id="ME">
    <Fill level="cd" values={meDistricts} scale="partisan" />
  </State>

  <Focused>
    <Fill level="cd" values={cdMargins} scale="partisan" />
    <Borders level="cd" />
  </Focused>
</Map>
```

- `<Region ids={…}>` is the primitive. `<State id>`, `<District id>`,
  `<County id>` are thin wrappers; `<Focused>` is a region whose ids come from
  the map's current focus. `useMapFocus()` for custom cases.
- Regions render nothing. They and their layers register into the map's
  context; the map compiles registrations into a few deck.gl layers (per
  level × layer kind), never one layer per region.
- **Precedence**: the most specific scope wins (region over national). Within
  one scope, later children paint over earlier ones; JSX order is z-order.
  A finer-level fill in a region draws over the coarser fill, so no holes are cut.
- **Loading**: registrations double as the fetch plan. `<State id="TX"><Fill
  level="county"/></State>` loads `state/48` detail and nothing else.
- **Shorthand**: `<State id="PA" fill="#ccc" label="PA" onClick={…}>` for the
  common case, so agents writing 50 of them don't need children each time.
- **Events**: region handlers fire before the map's, both fire; a region
  handler can stop the map-level one.

## Performance rules

- Per-unit arrays never go into React state. Components keep buffers outside
  React and pass deck.gl a version via `updateTriggers`; geometry is never
  re-uploaded when only colors change.
- Stable layer ids (`fill-county-48`) so deck.gl matches across renders.
- Layers leave the `layers` array to free GPU memory (not `visible: false`).
- Dev warning when `values` is a new same-length array every render.
- The camera lives in a [frame store](src/scene/frames.ts), not React state. Only
  the [stage](src/scene/Stage.tsx) renders per frame. Work that can wait uses
  `onRest`.
- Fills and borders are grouped by state. When a state's detail loads, the other
  states keep their SVG elements and WebGL paths.
- A moving map keeps its chosen labels and repositions them. It chooses again at
  rest, or after enough movement to uncover new ground.
- Run the [performance check](../../apps/components/README.md#navigation-performance)
  after changing the camera, renderers or labels.
- No module-level singletons. Several maps per page must work. Shared caches
  are fine; per-map state is in context.

## Labels

Try [Labels in Ladle](../../apps/components/src/map.labels.stories.tsx).
Use `<Labels />` for the map's geography or set `level` explicitly.
National state labels shorten as space gets tight, with leader lines for
small East Coast states. A focused map only labels units in that state.
During zoom the old labels fade out together and the destination labels
fade in together. Each layout moves with its map, keeping the same text
and placement throughout the fade. Reduced motion switches immediately.

```tsx
<Map focus={focus ?? null} onFocusChange={setFocus}>
  <Fill values={margins} />
  <Borders />
  {!focus && <Labels level="state" />}
  {!focus && <State id="GA" label="Runoff" />}
  <Focused><Borders level="county" /></Focused>
  <Cities />
</Map>
```

`text` takes a string or a function of geometry ID and name. Return null
or an empty string to hide a unit. For example, use
`<Labels level="county" text={(id, name) => notes[id] ?? name} />`
inside `<Focused>` for county annotations. More specific regions take priority,
then later siblings. The overlay skips labels that overlap or leave the
viewport. Regular labels pass pointer events through to fills. Labels use
Manrope Medium when available, falling back to the system font. All labels and city dots
default to white with a thin navy outline and no shadow. Set `color` and
`halo` with CSS colors, or use `halo="none"` to remove the outline.
Set `fontSize` in pixels and `minZoom` relative to national fit.

### Northeast boxes

Set `<Map northeastLabels="boxes">` with `<Labels level="state" />` to
replace the national leader lines with a column of boxes for MA, RI, CT,
NJ, DE, MD and DC. The default is `"lines"`. Try **Northeast boxes** and
**2024 margins** together in the Labels story.

Each box uses the state's fill color and keeps its custom label and
subtitle. Hovering or clicking a box works like pointing at the state.
Tab to a box and press Enter or Space to activate it. Without a state
fill the box is neutral and non-interactive. The column disappears
when a state is focused.

### Numeric subtitles

Use `subtitle` for a smaller second line. Try **2024 margins** in the Labels
story. The name and value move together and share one collision box.
Numbers display as supplied, including zero. Use a string for formatting.
Missing, blank and non-finite values leave just the name.

```tsx
<Labels level="state" subtitle={{ TX: 40, CA: 54, NY: 28 }} />
<State id="GA" label="Georgia" subtitle={16} />
<Cities subtitle={city => counts[city.state]?.[city.name]} />
```

`<Labels>` accepts a constant, a record keyed by unit ID (including postal
codes for states), or a function of `(id, name)`. For example,
`subtitle={id => shares[id]?.toFixed(1)}` keeps one decimal place.
`<Cities>` accepts a constant or a function of the city object. Neither
layer automatically uses the fill value.

### Cities

`<Cities />` draws dots and names in the focused state. Add `national`
to also show a smaller selection across the country. Both options work
with any map geography. State regions can restrict cities. County and
district scopes have no matches because the list only carries state IDs.

You can pass a different list in priority order, including a subset of
`US_CITIES`. The first place with room for its dot and name wins. Cities
and unit labels share collision checks, styling props and zoom thresholds.

```tsx
const selected = US_CITIES.filter(c => c.state === '48' || c.state === '35');
// Inside Map
<Cities cities={selected} national fontSize={13} />
```

Custom entries use `{ state, name, x, y, national? }`. Supply a postal code
or FIPS and projected coordinates in meters. Mark entries with
`national: true` for the optional nationwide view.

The [built-in list](src/cities.ts) is cartographic reference data bundled
with the SDK. It needs no table, API key, tile service or runtime fetch.
The 381 places across all states and DC, including the 31 national
candidates, are editorial selections for orientation. The dots represent
place locations. The list omits municipal boundaries and population rankings.

To refresh positions, match the seven-digit GEOIDs to the
[2024 Census Gazetteer places file](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html).
Use `INTPTLONG` and `INTPTLAT` as GeoJSON points. For coastal cities
and Alaska's large municipalities, substitute the primary coordinates
from [USGS GNIS Populated Places](https://www.usgs.gov/us-board-on-geographic-names/download-gnis-data)
(November 2026). The feature IDs are San Francisco 277593, Portland ME
573692, Boston 617565, Newport RI 1217986, Corpus Christi 1333380,
Anchorage 1398242, Juneau 1404263 and Monterey CA 1659762.
Project with mapshaper 0.8.10 `-proj albersusa`, as for the boundaries,
and round to whole meters. The map tests check each point against its
state's simplified land geometry.

## Free navigation

Set `navigation="free"` to drag, scroll or pinch across states without
selecting them. The focused map behavior remains the default. A free map
starts at national fit or `initialBounds` in projected meters. Focus and
`<Focused>` still describe an explicit selection. They do not control the
free camera or dim nearby states. Click-to-focus defaults off. At 8×
national fit the viewport and a small margin determine which state details,
water and local city labels are eligible. Use national fills and borders for
continuous coverage.

Pass a React ref of type `MapNavigation` as `navigationRef`. Use
`ref.current?.fit(bounds)` to jump to a region, `fit()` to return to the
US and `zoomBy(1)` to double the scale. A focused keyboard user can use
the arrow keys, +, − and Home. `onViewChange` reports the visible
`bounds` and log₂ zoom relative to national fit once the camera comes to
rest, so a page can hold the view in state without rendering on every frame.
Gesture zoom stops at 10.
Fixed maps do not intercept scroll or touch gestures.

### Metro detail

`<MetroDetail />` adds local context for 161 urban areas over 250,000 people:
the edge of the built-up area, highways, suburbs and neighborhoods. The map stays
quiet until you ask for one. Each metro is named once the map shows roughly
1,000 km or less across, and pointing at a name shows its detail and fades
everything else toward the page. It stays while the pointer is over the area.
Click or tap a name to hold it, then click the name again, click outside the
area or press Escape to let go. Names also take keyboard focus. It works with
free navigation, a focused state or a metro view.

```tsx
<Map geography="county" navigation="free">
  <Fill values={margins} />
  <Borders level="state" outline />
  <Cities national />
  <MetroDetail />
</Map>
```

| Prop | Default | |
| --- | --- | --- |
| `show` | `'hover'` | `'always'` draws every area in view without dimming, from about 500 km across. |
| `urban` | `'outline'` | `'fill'` tints the area instead, which shifts the colors of data underneath. `false` hides it. |
| `highways`, `suburbs`, `neighborhoods` | `true` | |
| `density` | `'balanced'` | `'minimal'` or `'detailed'` names |
| `only` | every area | Census urban area ids. `useMetroAreas()` lists them with names and bounds. |
| `urbanColor`, `highwayColor` | translucent ink | Darkens the colors underneath, like a multiply blend, so data stays readable. |
| `color`, `halo`, `fontSize` | neutral | Names |
| `attribution` | `true` | Credits OpenStreetMap and the other sources in the corner. If you turn it off, show the credit nearby. |

It draws above every border and below names, and leaves the map unchanged when it
is absent. Only the metro names take the pointer. Everything else passes through
to the units below. The map never waits for it. A small index loads first, then
an area's file, 45 KB at most, the first time it is shown. With
`show="always"`, areas near the viewport load instead, up to 40 at a time and four
downloads at once. Loaded areas stay in memory up to 12 MB (5 MB on small
screens). A failed download is tried again the next time the map comes to rest.

The files come from the shape source's `metros` entry, built by
[metro-context](../../pipeline/sources/metro-context/README.md). A source
without that entry draws nothing.

### Tilt

The national projection leans away from the center of the country, by about
13° at New York and −13° at Los Angeles. Maps stay in that projection unless
you set `tilt`, in degrees clockwise. `northTilt(place)` returns the value that
points north up at a point or bounds in projected meters:

```tsx
const nyc = metroById('new-york')!.bounds;
<Map focus="new-york" tilt={northTilt(nyc)}>…</Map>
```

A change of `tilt` eases into place. It works in both renderers and with fixed
or free navigation. Set it back to 0 for the national view.

### Projected overlays

For lightweight reference features such as a highway or a shaded urban area,
pass SVG elements to the map's `svgOverlay` prop. Coordinates use the same
projected meters as the shapes. Use `vectorEffect="non-scaling-stroke"` for
widths in pixels and `fillRule="evenodd"` for polygons with holes. The overlay
follows the camera in both renderers, above borders and water and below labels.
It passes pointer events through to the units underneath.

## SVG rendering

Wrap a tree in `<MapRendererContext.Provider value="svg">` to render its
maps without loading deck.gl. Switch to `value="progressive"` to keep the
interactive SVG while WebGL loads and draws at the fitted size. Both layers
share camera and scene state. If WebGL fails the SVG remains usable.
The default outside the sandbox is `webgl`. Both renderers use
the same shape source, camera, fills, hatching, borders, focus and event
handlers. Both use the same SVG label overlay. SVG builds paths from the regular geometry files at runtime.
This differs from the standalone sample with its prebuilt state paths.

## Status

Built: `<Map>` (camera fit, focus with dimming and animated zoom, hover/click
with unit ids, hover prefetch), regions, `<Fill>`, `<Borders>`, `<Labels>`, `<Cities>`, `<MetroDetail>`,
the `label` shorthand and `marginLegend()`. Not yet:
`<Arrows>`, `<Points>`, scales (`scale="partisan"`) and custom `geography={topo}`.

Implementation notes:

- `<Fill>` without `color` treats values as margins (dem − rep) and picks a
  palette band: tilt below 1 point, lean below 5, likely below 15, else solid
  (`cutoffs` to change). `color` takes a constant or `(value, id) => color`.
- `marginLegend()` returns `{ domain, colors }` in order from Republican to
  Democratic margins, including ties and missing units. Pass the same
  `palette`, `hues` and `cutoffs` used by `<Fill>` for custom bands.
  Labels show percentage points. Supply your own swatches for custom
  color functions or custom missing colors.
- `onFocusChange` reports postal codes; unit ids in events are geometry ids (FIPS).
- Fills compile to one layer per level per shape file (`fill-county-national`,
  `fill-county-48`); hatched units get a `-hatch` layer. Region-only levels draw
  a subset mesh so nothing transparent sits on top of picking.
- Levels with a national fill draw below region-only levels; otherwise JSX order.
  Borders draw above all fills.
- Small multiples: layer ids are prefixed per map and the view id is the map's,
  so a future `<MapGrid>` can collect each map's layers into one `DeckGL` with a
  view per map (`layerFilter` by prefix) instead of one GL context each.

## Geometry conventions

Shapes are pre-projected Albers USA (AK/HI inset) at build time by
[census-shapes](../../pipeline/sources/census-shapes/README.md). States,
counties and districts share one shoreline, and each state's detail file holds
its counties and districts. The map draws
x/y in an `OrthographicView` with no runtime projection. Feature ids match the
data's geography ids exactly. Pipeline guarantees every results unit has one shape.

## Depends on

Nothing of ours. deck.gl, topojson-client, earcut, react (peer).

## Not in scope

Loading tables, computing margins, controls, charts.

## Historical reference in `6e6b7bc`

`packages/web/src/map/*`: `ElectionMap.tsx` (split into the components above),
`geometry.worker.ts`, `decode.ts`, `GeometryCache.ts`, `camera.ts`,
`colors.ts`, `stateLabels.ts`. Keep the current renderer independent of the old global model and store.

## Work on it independently

`apps/components` stories with inline fixture values and the shapes from the
data CDN (or a local copy). No runtime or dataset needed.

## Open questions

- Per-state fitted projections vs zooming the national Albers map (zoom first;
  small states' CDs get tiny).
- Whether `<Highlight>` survives — it's mostly `<State id><Borders width={2}/></State>`;
  maybe only as hover sugar.
- Hex/cartogram layouts: same `values` contract, different geometry source.

## Progressive state maps

For standalone builds, generate a `stateSnapshot(topology, object)` from
`@models/map/snapshot` at publish time. Render `ProgressiveStateMap` from
`@models/map/progressive` with that snapshot, `values` (fractional margins
by state FIPS), `borders`, a controlled postal-code `focus` and
`onFocusChange`. Pass `readStateSnapshot(svg)` during hydration to reuse the
paths already in the document. The SVG handles hover and instant focus.

Omit `enhance` to stay on SVG. Passing a state shape file ({ file, object })
loads the full renderer after mount. The SVG stays interactive until the
first populated frame. `onRendererChange` reports `svg` or `deck` so a model
can change its update rate. Keep inputs above the renderer so changes made
during loading survive the switch. Use a build with dynamic import splitting.
This entry point supports state margins and borders only. Use the existing
`Map` for arbitrary layer stacks, counties and districts.
