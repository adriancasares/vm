# Frontend plan

## Goals

- NYT-style map: national view with states and counties, click a state to
  zoom in and see county detail.
- Live recompute: dragging a swing slider recolors the map at 60fps.
- Fast first load from a static CDN; instant on repeat visits.
- Flexible: the same map component shows observed results, projections,
  differences between elections, and demographic layers.
- All numbers come from `@models/core`; the frontend only renders.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Build | Vite + TypeScript | Fast dev server, static output, workers built in |
| UI | React | deck.gl has first-class React bindings; ecosystem |
| State | Zustand | Slice subscriptions; slider moves re-render only what uses them |
| Map | deck.gl, `OrthographicView` | GPU draw + picking; no basemap needed; scales to precincts |
| Geometry | topojson-client | Decode shared-arc TopoJSON |
| Charts | d3 (scales/shapes) + React SVG; Observable Plot for quick views | Control for polished charts, speed for exploration |
| Controls | Radix UI primitives | Accessible unstyled sliders, menus, popovers |
| Styling | Tailwind or CSS modules | Taste |
| Tests | Vitest (model), Playwright (smoke) | |
| Hosting | Cloudflare Pages or Vercel, static | CDN caching for data |

No Next.js for now: the app is client-side, and server rendering does not
speed up a map. Revisit for per-state SEO pages or link previews.

## Data flow

```
URL hash  ⇄  Zustand store (scenario JSON, selected state, view mode)
                  │
                  ▼
   core: dataset.run(scenario)        ← main thread at county scale; Worker later
                  │
        ResultSet (typed arrays aligned to geography index)
           │                         │
           ▼                         ▼
  colorize → Uint8Array RGBA    aggregate → state totals, electoral votes
           │                         │
           ▼                         ▼
   deck.gl polygon layer       React panels / charts
```

Rules that keep it fast:

- **Per-county arrays never go into React state.** A data store holds them and
  exposes a version counter; deck.gl receives the color buffer and the version
  via `updateTriggers`, so only colors are re-uploaded, never geometry.
- **Color lookup table.** Precompute 256 colors from a diverging scale; map
  margin → index. Coloring 3k counties is microseconds.
- **Geometry is processed once.** Decode + triangulate (in a Worker) once per
  file and cache the result.
- **Scenario lives in the URL.** Shareable links; back/forward moves between
  drill-downs.

## Map

### Geometry

- Source: Census cartographic boundary files (or `us-atlas`
  `counties-albers-10m.json`), **pre-projected to Albers USA** with AK/HI
  insets at build time. The browser draws x/y; no projection math at runtime.
- TopoJSON: each shared border stored once; state borders and the national
  outline derived with `topojson.mesh`.
- Two detail levels:
  - **National**: one heavily simplified county file (a few hundred KB gzipped).
  - **State**: one detailed file per state, loaded on drill-down.
- Geometry features carry the same `id` as core's geography table; on load
  they are reordered into the canonical index.

### Layers

1. County fills — `SolidPolygonLayer`, colors from buffer, picking on.
2. County borders — thin lines, shown past a zoom threshold.
3. State borders — thicker lines from the county mesh.
4. Hover highlight — one outline, separate tiny layer.
5. Labels — `TextLayer`, state/county names depending on zoom.
6. Later: shift arrows for trend views.

### Drilling into a state

1. Set `selectedState` in the store (and URL).
2. Animate the camera to the state's precomputed bounding box.
3. Fade other states' opacity down.
4. Swap in the state's detailed geometry when it arrives.

v1 zooms within the national Albers projection. Later: per-state fitted
projections with a cross-fade (closer to NYT).

### Memory

| Where | What | Released when |
|---|---|---|
| HTTP cache | raw `.topojson` / `.arrow` | Browser-managed; hashed names + `immutable` |
| JS heap | decoded typed arrays | Garbage-collected when unreferenced |
| GPU | deck.gl vertex/color buffers | Layer leaves the `layers` array (not `visible: false`) |

- Keep for the session: national geometry, all election/demographic arrays.
- `GeometryCache`: byte-capped LRU for per-state detail (~50 MB desktop,
  ~20 MB mobile). Never evict the open state.
- Only the selected state's detail layer is in `layers`; leaving a state frees
  its GPU buffers while the cache keeps the arrays.
- Stable layer ids (`counties-detail-48`) so deck.gl matches on re-render.
- Precincts (later): per-state chunks, cache 1–3 states.
- Prefetch a state's detail after ~150 ms of hover.

## Loading strategy

1. HTML ships with `<link rel=preload>` for national geometry, `manifest.json`,
   and the default election.
2. First paint: national map with the default election.
3. Idle: prefetch other elections' tables.
4. On demand: per-state detail geometry, demographics.

## Views (planned)

- **Results**: one election, colored by margin; hover tooltip with votes.
- **Swingometer**: base election + sliders (uniform margin, turnout, later
  demographic groups); electoral vote bar; tipping-point state.
- **Compare**: two elections, colored by shift; arrows.
- **Trends**: time series per state/county; small multiples.

## Directory layout (`packages/web`)

```
src/
  data/      store bindings to core Dataset, version counters
  map/       deck.gl layers, camera/transitions, color LUT, GeometryCache
  charts/    time series, bars, small multiples
  ui/        controls, panels, layout
  store.ts   Zustand store + URL sync
```

## Milestones

1. **Core** ✅: dataset loading, 2024 presidential, uniform/turnout swings,
   state aggregation, electoral votes, tipping point.
2. **Static map** ✅: national counties colored by 2024 margin, hover tooltip.
3. **Swingometer** ✅ (first pass): sliders → core → recolor; EV bar; URL sync.
4. **Drill-down** ✅ (first pass): camera transition, per-state detail
   geometry in a worker, byte-capped cache, hover prefetch.
   Remaining polish: label placement (bbox centers, some overlap), favicon,
   per-state projections.
4b. **Congressional districts**: `cd` geography in core (CD shapes already
   built); Maine/Nebraska EV splits; foundation for House/WAR analysis.
5. **Compare + trends**: presidential 2008–2024 on the current county
   geography ✅; base-election and "Compare with" pickers driving swing
   arrows and flips ✅. Senate 2016–2024 as base or comparison elections (seats bar replaces electoral votes) ✅.
   Remaining: side-by-side Compare view, Trends, House results.
6. **Demographic swings**: ACS/CVAP data, group-vote estimates in core.

## Open questions

- Per-state projection vs zooming the national Albers map.
- Tailwind vs CSS modules.
- Whether Maine/Nebraska congressional districts get their own geography
  level or a special-case table.
