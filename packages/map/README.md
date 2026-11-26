# @models/map

Map components: geometry + rendering. React + deck.gl. Knows nothing about
`@models/data` — it takes plain values keyed to geometry ids.

## Owns

- **Components**: `<Map>`, `<Fill>`, `<Borders>`, `<Labels>`, `<Arrows>` (shift
  arrows), `<Points>`, `<Highlight>`; hover/click events with unit ids.
- **Geometry**: loads TopoJSON shapes per level from the data CDN
  (`geography="county"`), or accepts custom topojson (`geography={topo}`).
  Decode + triangulate in a Web Worker; byte-capped LRU cache shared across map
  instances (~50 MB desktop, ~20 MB mobile); national file + per-state detail on
  drill-down; hover prefetch.
- **Camera**: fit to a state/unit (`focus="TX"`), animated transitions,
  respects `prefers-reduced-motion`.
- **Values**: normalize what users pass into one aligned buffer, cached by identity:
  - `Record<id, number>` — easiest for agents and hand-written data
  - `Map<id, number>`
  - `(id) => number`
  - typed array already in the geometry's order (fast path; order exposed as `useGeometry().ids`)
  - states accept FIPS or postal codes (`'48'` or `'TX'`)
- **Scales**: `partisan`, sequential, diverging, categorical; precomputed
  256-entry color LUTs. Exported as plain `{ domain, colors }` objects so `ui`
  legends can accept them structurally without importing this package.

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

## Performance rules (carried over from `nov25`)

- Per-unit arrays never go into React state. Components keep buffers outside
  React and pass deck.gl a version via `updateTriggers`; geometry is never
  re-uploaded when only colors change.
- Stable layer ids (`fill-county-48`) so deck.gl matches across renders.
- Layers leave the `layers` array to free GPU memory (not `visible: false`).
- Dev warning when `values` is a new same-length array every render.
- No module-level singletons. Several maps per page must work. Shared caches
  are fine; per-map state is in context.

## Geometry conventions

Shapes are pre-projected Albers USA (AK/HI inset) at build time; the map draws
x/y in an `OrthographicView` with no runtime projection. Feature ids match the
data's geography ids exactly. Pipeline guarantees every results unit has one shape.

## Depends on

Nothing of ours. deck.gl, topojson-client, earcut, react (peer).

## Not in scope

Loading tables, computing margins, controls, charts.

## Port from `nov25`

`packages/web/src/map/*`: `ElectionMap.tsx` (split into the components above),
`geometry.worker.ts`, `decode.ts`, `GeometryCache.ts`, `camera.ts`,
`colors.ts`, `stateLabels.ts`. Remove the dependency on the `model` singleton
and the Zustand store.

## Work on it independently

`apps/components` stories with inline fixture values and the shapes from the
data CDN (or a local copy). No runtime or dataset needed.

## Open questions

- Per-state fitted projections vs zooming the national Albers map.
- Hex/cartogram layouts: same `values` contract, different geometry source.
- WebGPU when deck.gl's support is stable.
