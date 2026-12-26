# @models/protocol

Type-only workspace package. Import with `import type`. No runtime validators
or message handlers exist yet.

- [CliReview, CliReceipt and LocalPreviewTable](src/cli.ts) connect the
  local CLI, the trusted browser and the web Worker. A review identifies
  the projected source and every Arrow file by name, byte count and hash.
  The target determines the opening view. Mode controls the included files
  and tables. Optional `verified` reports a matching local replay.
  A receipt names the publication version and source revision. Local samples
  and exclusions stay on loopback. CliBinding maps an entry or output to a
  publication ID. CliDestination provides the current settings, optional
  page avatar and last reviewed source and table digests. Its optional
  `items` list contains the other published results, for example
  `[{ kind: "dataset", name: "counties" }]`. A results-only destination
  sets `resultsOnly` and omits siblings from the unpublished notebook.
- [Notebook, RunPlan, Job and Run](src/notebook.ts) connect the
  [parser](../notebook/README.md), web host and
  [personal worker](../../workers/local/README.md). The worker receives
  resolved inputs and executable steps. Only run metadata and output names
  return in the history API.
- [ArtifactMeta, Revision and Visibility](src/artifact.ts) are the existing
  web API and store types. The revision hash covers saved sources. Optional
  `presentation` describes the published card, for example
  `{ description: "A turnout model", icon: { state: "WA", face: "Wink", color: "mint", hat: "Cap" } }`.
  The face selects a complete expression. Omit the hat for a bare state.
  Thumbnail IDs refer to host-served images, never arbitrary URLs.
- [HostToFrame, FrameToHost, ModelsHost and ParamSchema](src/preview.ts)
  define the first local preview. See [typed examples](../compile/test/preview.ts).

## Local preview v1

1. The runtime installs `globalThis.__models` and sends `booted`. The host
   waits for this before sending the latest successfully compiled draft.
2. On each edit the editor increments a request ID before compiling. Discard
   outdated compiler results. On success send `preview` with the emitted
   entry path, modules, initial params and theme. A local CLI preview using
   `selectedTable()` also receives its bound table via the initial private port
   message. Hosted releases keep using one-use tickets. A compile failure stays
   in the editor and leaves the current frame alone.
3. The frame imports the draft, mounts its default React export and sends
   `ready` with the complete registered schema. A later schema change may
   repeat `ready`. On failure send `error` and keep the last good view.
   Only the latest preview request may replace an existing view. Echo its ID
   on replies so the host can discard stale results.
   After showing the frame, the host can send `shown` once for that request
   to start optional work like WebGL initialization. Older hosts can omit it.
4. For the mounted request, the host sends `params` patches and `theme`
   without recompiling. In-frame changes send `paramChange`. Host updates
   notify subscribers without echoing back. Validate values against the
   registered schema. The host owns URL query params.
5. A host with a market binding sends `market` snapshots to the mounted
   request. Readers can change independent params without writing a price.
   No message from the frame can select a provider or trigger a fetch.
6. On explicit user action send `capture` to the live frame. Accept a
   `captured` PNG buffer (null on failure) only for the matching request and
   capture IDs. Preview the result in the host before publishing.
7. `ModelsHost` is local to the iframe. Registration and subscription return
   cleanup functions. Outside the runtime, UI hooks use local state.

Check message source, origin, version and payload at runtime before acting on
them. TypeScript alone cannot validate a postMessage. Do not send credentials,
tables, geometry or a React tree over this channel. Keep changes additive
within v1. Loading a saved hash, console forwarding, resize and
heartbeats are future extensions.

## Notebook contracts

[Notebook](src/notebook.ts) separates document order from the explicit bindings
that order computations. The [county example](../../examples/notebooks/county-clusters/clusters.notebook.md)
uses versioned public tables. A job contains resolved SQL and Python steps only.
A worker claims work for its own account and returns Arrow files keyed by block
or named output. The TSX view reads a selected table inside the preview sandbox.
Run plans and results stay private. Publishing is a separate operation.

An [input fence](../notebook/README.md#input-blocks-and-stable-ids) occupies a
position in `Notebook.blocks` and binds its table at `Notebook.inputs[block.id]`.
Domain declarations have no binding. Execution plans exclude input blocks.
Block `uid` survives renaming the human-readable `id`.
