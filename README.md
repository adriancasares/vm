# models

[Open the Cloudflare playground](https://models.adrianfcasares.workers.dev)
to edit a React artifact, change its controls and see the map update in a
sandboxed iframe. Try **State swing** with fictional counts or **Boundary atlas**
with US state, county and congressional district shapes. Edits last until refresh.

In the [local playground](http://localhost:2710/?example=counties), choose
**County swing** to compare presidential margins in 2016, 2020 and 2024
or see how each county shifted between elections.

The [standalone swingometer](apps/web/playground/README.md#standalone-sample)
shows a map before JavaScript runs, hydrates the SVG controls and optionally
loads deck.gl for animated zoom and continuous updates.

Open [the notebook importer](http://localhost:2700/notebook?import) on the web host
and choose **Try county clustering** to run DuckDB and Python on your
computer, map the result and save a standalone artifact. See the
[notebook guide](docs/notebooks.md) for setup and examples.

Or open a local folder with the [Bun CLI](packages/cli/README.md).
Run the [Texas notebook](examples/README.md#texas-county-swing) on your
machine, preview it in the web app and sign in to publish a notebook, map or table.

Browse [public datasets](http://localhost:2700/datasets) or fork their
[notebooks](datasets/README.md). The same guide covers private imports
of the historical, Minnesota and national election collections.

Try the separate [notebook editor playground](apps/notebook-playground/README.md)
with `pnpm --filter @models/notebook-playground dev`. Open
[localhost:2720](http://localhost:2720/) to edit rich text, drag blocks and
run SQL against sample data without signing in.

**Start with [AGENTS.md](AGENTS.md) to pick an independent task.**

Read the [product assessment](docs/product.md) and [proposed release gates](docs/roadmap.md)
for the longer-term plan. The [Texas swing notebook](examples/README.md#texas-county-swing)
and [model design guide](docs/model-design.md) give agents a worked example.

| Track | Working today | Next milestone |
| --- | --- | --- |
| [Notebooks](docs/notebooks.md) | Private files, versioned inputs, personal workers, and independent notebook, dataset and artifact releases with history and forks. | Compare local edits with the upstream revision. |
| [Artifact platform](apps/web/playground/README.md) | Single-file TSX editor, compiler, sandbox runtime, schema controls and error recovery. Separate [web host](apps/web/README.md) with auth, file uploads, compiled releases and an editable state map starter. | Verify a deployed model with its isolated [sandbox Worker](workers/usercontent/README.md) and live Polymarket input. |
| [US maps and UI](apps/components/README.md) | [Map layers](packages/map/README.md), focus, [controls, tooltips, legends and bars](packages/ui/README.md) with Ladle stories. | Expand model examples and geographic overlays. |
| [Data and geography](pipeline/README.md) | Content-addressed Arrow releases, vintage checks, [data SDK](packages/data/README.md) and projections. Public MEDSL county returns for 2016–2024. The separate 2008–2024 archive stays local. | Verify redistribution rights and add upstream refresh adapters and crosswalks. |

## Local development

Use Node 22.18+ and pnpm 10.14.0 from the repo root.

```sh
pnpm install --frozen-lockfile
pnpm contracts                 # typed handoffs and offline geography checks
pnpm typecheck
pnpm test
pnpm --filter web playground:build
pnpm --filter web playground:dev  # http://localhost:2710
```

Use `pnpm deploy:preview` to publish local changes to
[models-playground](https://models-playground.adrianfcasares.workers.dev).
See [deployment targets](apps/web/playground/README.md#deployment-targets)
for the production workflow.

Run `pnpm stories` for the component gallery. For the web host, run
`pnpm --filter web db:migrate:local` then `pnpm --filter web dev` (port 2700).
See [web configuration](apps/web/README.md#config) for local auth setup.
These development servers run independently.

## Where to look

- [Agent assignments, dependencies and checks](AGENTS.md)
- [Host and iframe handshake](packages/protocol/README.md) and [preview examples](packages/compile/test/preview.ts)
- [Public docs](docs/README.md), served at `/docs` by the web host, including [general election data availability](docs/data-availability.md)
- [Dataset releases and redistricting](pipeline/README.md) and [example manifest](pipeline/fixtures/manifest.ts)
- [Product direction](docs/product.md), [decisions](docs/decisions.md) and [planned runtime releases](docs/runtime-versioning.md)
- [Example artifacts](examples/README.md) and [planned link previews](workers/og/README.md)

## Repository history

Work from the current tree. The old results app, called `nov25` in earlier notes,
is preserved in commit `6e6b7bc`. The artifact platform starts at `42ed15d`.
Use `git show 6e6b7bc:packages/core/src/dataset.ts` or
`git ls-tree -r --name-only 6e6b7bc pipeline` to inspect prior work in place.
The old app's global state, v1 manifest and directory layout are historical.

## License

You can read this code, but it is not open source. The [license](LICENSE)
allows no other use, apart from running official releases of the CLI.
[Data and logos from others](LICENSE-DATA.md) keep their own terms.
