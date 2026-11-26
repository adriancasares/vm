# @models/protocol

Shared types (and tiny validators) for every boundary in the system. Types
only, plus zod-style runtime checks for messages and API bodies. Everything
can depend on it; it depends on nothing.

## Owns

- **Host⇄iframe messages**
  - host → iframe: `load { hash }`, `params { values }`, `theme { mode }`, `screenshot`, `ping`
  - iframe → host: `ready { paramsSchema }`, `error { message, stack, file, line }`,
    `console { level, args }`, `paramChange { name, value }`, `resize { height }`,
    `event { kind, unitId }`, `screenshot { png }`, `pong`
  - every message carries a `v` (protocol version); changes are additive within a major
- **`ModelsHost`**: interface `runtime` installs on `globalThis.__models` and
  `ui` consumes — params get/set/subscribe, schema registration, theme, events.
- **Params schema**: `{ name, kind, default, label, min/max/step | options }`.
- **Artifact metadata**: `{ id, title, owner, files: string[], entry, runtime: semver range,
  usedExports: string[], codeHash, published?: hash, forkedFrom? }`.
- **API bodies**: save, publish, fork, list, data-describe; DO WebSocket messages
  (`revision { hash }`).
- **Runtime index**: shape of `runtime:index` in KV and `runtime.json`.

## Rules

- Additive changes only within a protocol major; old runtimes keep talking to new hosts.
- No behavior here beyond validation and constants.

## Work on it independently

It's types. Changes here are the coordination point between packages, so
review them with the owners of both sides.
