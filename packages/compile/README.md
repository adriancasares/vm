# @models/compile

Turns artifact source files into servable ES modules. Runs in the browser
(editor preview) and in Workers/DOs (on save). Transpile-only — no bundling.

## Owns

- **Transpile** TS/TSX → JS with sucrase (`jsx: automatic`, import source
  `react`). Line numbers are preserved, so runtime stack traces point at the
  right source line without source maps.
- **Import checks**: allow `react`, `react/jsx-runtime`, `@models/*`, and
  relative imports between the artifact's own files. Reject anything else with
  a clear error (no other React copy, no arbitrary npm — for now).
- **Used exports**: record which `@models/*` exports are imported; resolve the
  artifact's runtime floor from the runtime's `api.json`
  (see [runtime-versioning](../../docs/runtime-versioning.md)).
- **Hashing**: `codeHash = sha256(sorted compiled files)`; same code → same
  hash → already cached.
- **Diagnostics**: syntax errors with file/line/column in a shape the editor and
  the API (for agents) both display.

## API sketch

```ts
const out = compile({ 'model.tsx': src, 'lib/fit.ts': src2 }, { entry: 'model.tsx', api });
// { files: { 'model.js': '…', 'lib/fit.js': '…' }, codeHash, usedExports, runtimeFloor: '1.5.0', diagnostics: [] }
```

## Depends on

`@models/protocol`, sucrase. Must stay small enough for a Worker bundle.

## Not in scope

Type checking (the editor runs TS in Monaco against the runtime's
`types.d.ts`; agents get type errors from the API's optional check endpoint
later), storage, serving.

## Work on it independently

Pure function; vitest with fixture files under `examples/`.
