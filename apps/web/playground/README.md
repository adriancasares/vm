# Models playground

[Open the public preview](https://models-playground.adrianfcasares.workers.dev).
Change the uniform swing, hover a state, toggle borders or edit the TSX.
Choose Boundary atlas to compare states, counties and congressional districts.
Run manually with Cmd/Ctrl + Enter or let Auto-run compile after a short pause.
The drafts for each example stay in the tab until refresh.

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

## Deploy the public example

The static Worker has its own [config](wrangler.jsonc) pinned to the project
account. It has no database, R2, auth or API bindings. Build first and
deploy this config explicitly. On the project owner's machine the Wrangler
profile for this account is `personal`.

```sh
pnpm --filter web playground:build
pnpm --filter web exec wrangler deploy --config playground/wrangler.jsonc --profile personal
PLAYGROUND_URL=https://models-playground.adrianfcasares.workers.dev pnpm --filter web playground:test
```

Keep `pipeline/dist/demo` exclusively for the public synthetic release. The
[build](build.mjs) copies that directory, including shapes and the Arrow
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
  sync or support for multi-file drafts in the playground. The separate
  authenticated web app still stores raw sources.
