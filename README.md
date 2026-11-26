# models

Artifacts for election models. We provide clean election data and map/UI
building blocks; people (and their coding agents) write small React programs
that turn them into swingometers, forecasts, shift maps, CD analyses — whatever.
Those programs run in a sandboxed iframe, can be edited live, and publish to a
shareable URL or embed.

We don't build features like a swingometer into the product. Someone writes one
as an artifact.

The previous single-app version (headless core + deck.gl site + pipeline) is on
the `nov25` branch. Most of its code and lessons carry over; see each package's
README for what to port.

## Layout

```
packages/            the SDK and the pieces the platform is built from
  data/      @models/data       datasets, geographies, results, projections. Pure TS.
  map/       @models/map        <Map>, <Fill>, <Borders>… React + deck.gl. No data dependency.
  ui/        @models/ui         controls, bars, legends, layout, useParam. React only.
  runtime/   @models/runtime    boots artifacts inside the iframe; host bridge; hot reload
  protocol/  @models/protocol   shared types: host⇄iframe messages, artifact metadata, API
  compile/   @models/compile    transpile + import checks + hashing (browser and Worker)
apps/
  web/                          main-domain host: viewer, editor, /explore, gallery
  components/                   Ladle stories for map + ui with inline fixtures
workers/
  api/                          main-domain Worker: /api, auth, ArtifactDO
  usercontent/                  sandbox-domain Worker: shell HTML, artifact files, CSP
  og/                           link-preview images
pipeline/                       source data → Arrow + manifest → data CDN
examples/                       full artifact files: templates, docs, regression fixtures
docs/                           cross-cutting design (decisions, versioning, product)
```

Each directory has a README saying what it owns, its API sketch, what it may
depend on, and how to work on it without the rest of the repo.

## Dependency rules

```
protocol   ← nothing (types only)
data       ← nothing
map        ← nothing of ours
ui         ← protocol (types only)
runtime    ← protocol          (loads React + SDK through the import map, never bundles them)
compile    ← protocol
apps/web   ← protocol, compile, data, map, ui
workers/*  ← protocol, compile
```

`map` and `ui` don't know `data` exists. Components take plain values; `data`
is one convenient way to produce them. Nothing imports from `apps/` or
`workers/`.

## Working independently

The contracts between pieces are small and written down:

| Contract | Defined in | Used by |
|---|---|---|
| `values` accepted by `<Fill>` etc. (Record, Map, fn, aligned typed array) | `packages/map` | artifacts, explore |
| Structural `Scale` (`{ domain, colors }`) | `packages/map` exports, `ui` accepts structurally | legends |
| `ModelsHost` (params, theme, events) installed on `globalThis.__models` | `packages/protocol` | `runtime` provides, `ui` consumes |
| Host⇄iframe messages | `packages/protocol` | `runtime`, `apps/web` |
| Manifest + Arrow tables | `packages/data` + `pipeline` | data CDN |
| Runtime index + per-version `runtime.json` | `docs/runtime-versioning.md` | release build, `usercontent`, `compile` |

Anything that needs another piece to exist can stub the contract: `ui` falls
back to local state when no host is installed, `map` stories use inline
fixtures, `runtime` can be booted by a static HTML file with a fake host.

## Build order

1. `data`, `map`, `ui` + `apps/components` + `/explore` in `apps/web`. No runtime or backend.
2. `protocol`, `compile`, `runtime`; the editor in `apps/web` runs drafts in a local iframe.
3. `workers/usercontent`, `workers/api`, `ArtifactDO`: save, publish, view, embed.
4. `workers/og`, gallery, forks, visual-regression gate for runtime releases.

## Docs

- [docs/decisions.md](docs/decisions.md) — what we decided and why, including what we rejected
- [docs/runtime-versioning.md](docs/runtime-versioning.md) — runtime bundles, semver ranges, auto-bumps, release gate
- [docs/product.md](docs/product.md) — audience, wedge, risks
