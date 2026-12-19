# apps/components

**Today** the gallery contains [map stories](src/map.stories.tsx).
Add UI stories in their own files. The pipeline contract tests also read the
local shapes and county margins. Run `pnpm contracts` after fixture changes.

Ladle stories for `@models/map` and `@models/ui`. The component gallery and the
place to build components in isolation.

- Fixture values inline (`Record<id, number>`) — components don't need the dataset.
- Shapes from the data CDN, or a local copy for offline work.
- No host installed, so `useParam` uses local state.
- Each story's source doubles as documentation; the best ones get promoted to
  `examples/`.
- Later: the release gate renders these too, for screenshot diffs.

## Run

```sh
pnpm stories        # from the repo root; Ladle on http://localhost:61000
```

`public/geo/shapes` is a copy of the shape files from `6e6b7bc`, laid out like the data
CDN. Fixture margins in `src/fixtures` come from that snapshot, except the
district values, which are synthetic or approximate (marked in the stories).
