# Runtime versioning

## What a runtime is

One versioned bundle of everything an artifact can import: React,
`@models/data`, `@models/map`, `@models/ui`, and the `@models/runtime` boot
code, built together at release. Artifacts refer to a runtime version, never to
individual package versions.

Every version is uploaded once and kept forever:

```
runtime.models.app/v/1.4.2/
  runtime.json      version, React version, package versions, file hashes, built-at
  importmap.json    "react" → ./react.[hash].js, "@models/map" → ./map.[hash].js …
  types.d.ts        public API of this version (editor + agents)
  api.json          export name → version it was introduced in
  *.[hash].js       code-split ES modules
```

All files are `Cache-Control: immutable` with `Access-Control-Allow-Origin: *`.
There is one runtime flavor; artifacts that don't import `@models/map` never
download deck.gl.

## Resolution at serve time

Artifacts store a range; the usercontent Worker resolves it when rendering the
shell HTML.

```
artifact meta   { runtime: "^1.4" }
KV runtime:index
  { stable: ["1.0.0", …, "1.6.1"], next: "1.7.0-beta.3", yanked: ["1.5.0"], rollout?: {...} }
"^1.4" → newest stable 1.x not yanked → 1.6.1 → its importmap inlined into the shell
```

- Patch and minor releases reach every artifact automatically (within the
  shell's `s-maxage`, ~60 s).
- Majors never auto-apply. Old majors stay served. The editor offers "Upgrade to
  v2", with a codemod where possible.
- Rollback = yank in KV. No rebuilds.
- Fully frozen embeds: `/a/{id}/@{codeHash}/?runtime=1.6.1`.
- `runtime: "next"` lets editors opt into prereleases.

The code hash covers only compiled user files, so the same code works across
runtime versions without recompiling.

## Automatic bumps

**Release bump.** CI diffs the new public `.d.ts` against the previous
version's `types.d.ts` (API Extractor or a d.ts diff):

| Public API change | Bump |
|---|---|
| Export removed; prop/type narrowed | major |
| New export or new optional prop | minor |
| No type change | patch |

A release can be marked major by hand for breaking behavior the types can't
show. Nobody types a version number.

**Artifact floor.** `compile` records which SDK exports an artifact imports and
looks each up in `api.json`. The range's lower bound becomes the newest of
those (`<Hexbin>` since 1.5 → at least `^1.5`). Updated on every save, so a
rollback can never serve an artifact a runtime missing what it uses.

## Release gate

Auto-applied minors are only safe if they don't break things that aren't in the
types (a default color, label placement). Promotion:

1. Build candidate, upload to R2, set as `next`.
2. Headless render of `examples/` and a sample of the most-viewed published
   artifacts on current vs candidate: screenshot diff + console errors.
3. Clean → `stable`. Dirty → blocked, with the diff attached.
4. Optional gradual rollout: a percentage of shell renders, by hash of artifact id.

Rule for SDK authors: within a major, behavior changes ship opt-in (new prop,
new scale name). Defaults change only in majors.

## Later

The same scheme can apply to data: artifacts ask for `president-2024@^1`, and
corrected data reaches them automatically.
