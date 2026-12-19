# models

Build election models as small React artifacts. The goal is to edit an artifact
in a playground, see it update in a sandboxed iframe, and import US maps, UI
components and versioned datasets. A swingometer or forecast is an artifact
someone writes with the SDK.

**Start with [AGENTS.md](AGENTS.md) to pick an independent task.** The three
tracks can progress at the same time. The package READMEs describe the target
design as well as current code.

| Track | Working today | First integration milestone |
| --- | --- | --- |
| [Artifact platform](apps/web/README.md) | SSR host, auth, artifact API, storage, viewer shell. [Protocol](packages/protocol/README.md) and [compiler](packages/compile/README.md) types. | Edit TSX locally, see a sandboxed preview, change a declared parameter and recover from a bad edit. |
| [US maps and UI](apps/components/README.md) | [Map](packages/map/README.md), fills, borders, regions and focus for states, counties and congressional districts. Ladle stories and local shapes. | Build [UI controls](packages/ui/README.md) and legends in isolation, then use the same components in an artifact. |
| [Data and geography](pipeline/README.md) | [Manifest and source types](packages/data/src/index.ts), example metadata and fixture compatibility tests. | Build a reproducible release, load its Arrow table in the frame and verify that the table matches the requested boundaries. |

There is no runnable artifact editor, iframe runtime, published data service or
dataset builder yet. The web app currently saves **source** files. The viewer
points to the future [sandbox Worker](workers/usercontent/README.md).

## Local development

Use Node 22 and pnpm 10.14.0 from the repo root.

```sh
pnpm install --frozen-lockfile
pnpm contracts                 # typed handoffs and offline geography checks
pnpm typecheck
pnpm test
```

Run `pnpm stories` for the component gallery. For the web host, run
`pnpm --filter web db:migrate:local` then `pnpm --filter web dev` (port 2700).
See [web configuration](apps/web/README.md#config) for local auth setup.
The two development servers run independently.

## Where to look

- [Agent assignments, dependencies and checks](AGENTS.md)
- [Host and iframe handshake](packages/protocol/README.md) and [preview examples](packages/compile/test/preview.ts)
- [Dataset releases and redistricting](pipeline/README.md) and [example manifest](pipeline/fixtures/manifest.ts)
- [Product direction](docs/product.md), [decisions](docs/decisions.md) and [planned runtime releases](docs/runtime-versioning.md)
- [Example artifacts](examples/README.md) and [link previews](workers/og/README.md) are planned.

## Repository history

Work from the current tree. The old results app, called `nov25` in earlier notes,
is preserved in commit `6e6b7bc`. The artifact platform starts at `42ed15d`.
Use `git show 6e6b7bc:packages/core/src/dataset.ts` or
`git ls-tree -r --name-only 6e6b7bc pipeline` to inspect prior work in place.
The old app's global state, v1 manifest and directory layout are historical.
