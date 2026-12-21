# Models playground

[Open the live playground](https://models.adrianfcasares.workers.dev).
Change the uniform swing, hover a state, toggle borders or edit the TSX.
Choose [County swing](http://localhost:2710/?example=counties) locally to
switch between 2016, 2020 and 2024 presidential margins. Each margin is the Democratic vote share minus
the Republican share. Swing is the change in that margin, in percentage points. Blue indicates movement toward Democrats and red toward Republicans.
Click a state to zoom, hover a county for its numbers or choose All states
to reset the map. Gray marks [unmatched reporting units](../../../pipeline/README.md#public-county-results).

Choose Boundary atlas to compare states, counties and congressional districts.
Run manually with Cmd/Ctrl + Enter or let Auto-run compile after a short pause.
The drafts for each example stay in the tab until refresh.

Maps and controls appear together with interactive SVG. Once the preview
is visible, WebGL loads in the background. The SVG stays in place until the
first fitted WebGL draw, and stays interactive if the upgrade fails.
Add `?lite` to the playground URL for SVG rendering across examples and
edits. Regular artifact maps still load the geometry their layers request,
including counties and districts. Their sandbox skips deck.gl and WebGL.
Remove the flag and reload to return to normal rendering.

## Standalone sample

Open [State swing](http://localhost:2710/swingometer) after starting Wrangler,
or [SVG only](http://localhost:2710/swingometer?lite) to skip WebGL. In lite
mode, **Switch to normal** removes the flag and starts the upgrade in place,
keeping the current swing, borders and zoom. The
**Standalone sample** link always opens the built-in scenario. It does not
include changes made in the editor.

The [build](standalone.mjs) renders a trusted [template](../app/standalone/Swingometer.tsx)
from the same fictional votes and shapes as the editable example. Never pass
user code to the Node renderer. Precomputing all 61 half-point projections
with `ResultSet.swing` is practical for this one-slider example. For models with
many inputs, apply [useModelValue](../app/standalone/useModelValue.ts) before
expensive calculations instead of precomputing every combination.

1. The sandboxed document includes state paths, legend, counts and disabled
   controls. It displays without scripts or separate geometry requests.
2. Preact hydrates the existing SVG. Hover and instant zoom work immediately.
   Controls track input while the map samples the latest value every 100 ms.
3. Unless `?lite` is present, a WebGL 2 capable browser imports deck.gl in the
   background and loads a state-only extract of the same topology. The first
   populated frame replaces the SVG. Focus, slider and borders stay in the
   parent. Animation and unthrottled updates are available after the switch.
   Failed imports or requests leave SVG active.

The editor uses React and draws the initial SVG from the requested geometry. The standalone build
does not ship the editor, compiler, Arrow reader or county geometry.

## Typography

The editor, sandbox and standalone page each link the same local
[`@models/ui/fonts.css`](../../../packages/ui/src/fonts.css) bundle.
Browsers can cache the hashed files under `/fonts/` for one year without
revalidation. The browser revalidates `/fonts.css` to discover new filenames
when a font changes. Artifacts can use
the [type roles](../../../packages/ui/README.md#typography-and-color)
or override the CSS variables on a wrapper without external requests.

## Build and test

Run at the repo root with Node 22.18+ and pnpm 10.14.0.

```sh
pnpm install --frozen-lockfile
pnpm --filter web playground:build
pnpm --filter web playground:dev
```

Open http://localhost:2710. Rebuild after changes to SDK code, examples or the
host. Code typed into the playground compiles in the browser.

```sh
pnpm --filter web exec playwright install chromium
pnpm --filter web playground:test
```

Playwright uses an existing local server or starts Wrangler for the test.
Set `PLAYGROUND_URL` to exercise an already deployed copy instead.

## Deployment targets

Both Workers serve the same static build, with no database, R2, auth or API
bindings. The [config](wrangler.jsonc) pins the account. The project owner's
local Wrangler profile is `personal`.

| Target | How to publish |
| --- | --- |
| [models-playground](https://models-playground.adrianfcasares.workers.dev) | Run `pnpm deploy:preview` from the repo root. This builds and deploys the local checkout without a Git push. |
| [models](https://models.adrianfcasares.workers.dev) | Push to `main`, or run the CI workflow on `main` with target `models`. The workflow checks and builds the project before deploying with `--env production`. |

GitHub Actions needs the repository secret `CLOUDFLARE_API_TOKEN` with Workers
Scripts write access to the project account. If absent, CI warns and skips
publication. To release a checked-out main commit directly and verify it:

```sh
pnpm --filter web playground:build
pnpm --filter web exec wrangler deploy --config playground/wrangler.jsonc --env production --profile personal
PLAYGROUND_URL=https://models.adrianfcasares.workers.dev pnpm --filter web playground:test
```

Keep `pipeline/dist/demo` for the public release of fictional state counts
and CC0 county returns. The [build](build.mjs) copies that directory, including shapes and the Arrow
tables. Historical releases in its parent remain local.

## Boundaries

- [The editor](../app/editor/main.tsx) imports [examples](../../../examples/README.md)
  as text. [The preview controller](../app/editor/preview.ts) compiles one
  file and sends its emitted JS via a private MessagePort to an opaque-origin
  iframe. The iframe has only script permission. Its CSP restricts fetches to
  this Worker. Keep private files and credentials out of the preview.
- [The runtime](../../../packages/runtime/README.md) loads the model as a blob
  module. React and the SDK resolve through an import map. The frame fetches
  `/data/manifest.json`, Arrow tables and geometry itself. Geometry decodes
  inline because the sandbox lacks a same-origin worker context.
- Each source edit stages a new frame. A failed compile or initial render
  leaves the previous frame visible. Parameter changes update the mounted
  frame directly. Preview remounts lose local React state and SDK caches.
- This checkpoint is for testing your own code. Infinite loops can stall
  a browser tab. There is no server-side saving, publishing, URL parameter
  sync or support for multi-file drafts in the playground. The [authenticated web app](../README.md) has a
  separate [sandbox deployment](../../../workers/usercontent/README.md).
