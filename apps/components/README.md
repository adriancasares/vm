# apps/components

Ladle stories for `@models/map` and `@models/ui`. The component gallery and the
place to build components in isolation.

- Fixture values inline (`Record<id, number>`) — components don't need the dataset.
- Shapes from the data CDN, or a local copy for offline work.
- No host installed, so `useParam` uses local state.
- Each story's source doubles as documentation; the best ones get promoted to
  `examples/`.
- Later: the release gate renders these too, for screenshot diffs.
