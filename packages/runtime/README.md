# @models/runtime

The [preview runtime](src/index.tsx) boots one TSX draft per sandbox. The host
transfers a MessagePort and stages a fresh iframe for each successful compile.
The previous frame stays visible until the new one reports ready. Param changes
update the mounted tree in place. The optional third argument to `boot`,
`beforeReady`, runs after mount and delays the initial ready message until
its promise resolves. The web shell uses it for fonts and the initial SVG
draws with a three-second limit. The optional fourth argument, `onShown`,
runs once when the host acknowledges the mounted request with `shown`.
This starts the optional WebGL upgrade. See the [preview protocol](../protocol/README.md).

On `capture`, the runtime loads html-to-image inside the sandbox and
rasterizes the mounted DOM including canvas contents. This is best effort.
Unavailable images or WebGL buffers can leave gaps. The host offers upload
as a fallback. A failed capture leaves the running model alone.

The port handshake checks both the parent window and its exact origin.
The playground defaults to the shell URL’s origin. The authenticated local
viewer [builds a separate shell](../../apps/web/playground/build.mjs) with
the trusted parent origin fixed to `http://localhost:2700` in both the
document and its frame-ancestors policy.

## Longer-term design

Runs inside the sandboxed iframe. Boots an artifact, bridges to the host, and
hot-reloads new revisions. Built and released together with React and the SDK
as one versioned runtime bundle — see
[docs/runtime-versioning.md](../../docs/runtime-versioning.md).

## Owns

- **Shell template**: the HTML the usercontent Worker renders per artifact —
  inlined import map for the resolved runtime version, entry URL, modulepreload
  hints, CSP meta (the Worker also sends CSP headers).
- **Boot**: import the entry module, mount its default export with React,
  wrap it in an error boundary that **keeps the last good render** and reports
  the error.
- **Bridge**: implements `ModelsHost` from `protocol` and installs it on
  `globalThis.__models`; speaks the host⇄iframe message protocol (params in/out,
  theme, resize, errors with stacks, console forwarding, params schema).
  Works without a host too (direct visits, third-party embeds): params come from
  the URL fragment.
- **Reload**: on a new revision (from the host, or the draft WebSocket),
  `import('/a/{id}/@{hash}/model.js')` and re-render the root. SDK modules are
  never re-imported, so dataset caches, geometry, and GPU buffers survive.
- **Watchdog**: heartbeat so the host can detect a hung frame and replace it.
- **Screenshot**: on request, `canvas.toBlob()` composited with the DOM, posted
  back once (also used by the release gate).

## Local preview boot sequence

```
local sandbox HTML with an import map
  → runtime boot.js
  → install __models host (params from #fragment, then host messages)
  → post { v: 1, type: 'booted' }
  → receive preview → import draft entry → render <ErrorBoundary><Model/></ErrorBoundary>
  → post { v: 1, type: 'ready', requestId, paramsSchema }
```

## Depends on

`@models/protocol`. Loads React and the SDK through the import map at runtime;
never bundles them (one React instance, or hooks break).

## Not in scope

Compiling (that's `compile`, done before files are served), storage, auth.

## Work on it independently

A static `dev.html` with a hand-written import map pointing at local builds,
plus a fake host page that sends messages. No Worker or DO needed.

## Open questions

- Console forwarding volume limits (rate-limit, truncate large objects).
- Whether drafts get their WebSocket in the runtime or via the host relaying messages.
