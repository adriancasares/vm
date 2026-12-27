# Dataset notebooks

Open one with the [votermodels CLI](../packages/cli/README.md). For example,
`votermodels open datasets/public/president.notebook.md` runs the notebook on
your computer and shows it in the browser.

## Public datasets

Visit [Datasets](http://localhost:2700/datasets) to preview, download or use
a table. The notebooks below read the same inputs by dataset pin.

| Notebook | Tables |
| --- | --- |
| [Presidential elections](public/president.notebook.md) | MEDSL V20 counts and 2016, 2020 and 2024 county results |
| [Map geography](public/geography.notebook.md) | States and electoral votes, reporting units, congressional districts and election-year comparison keys |
| [State swing](public/demo.notebook.md) | Fictional margins and synthetic counts |

Each input or output has a separate [release](public/releases.json).
The host bundles these read-only v1 snapshots at build time. The
[public builder](../pipeline/publish/catalog.ts) uses the map release's
validated Arrow tables plus the source extracts and comparison keys.
No notebook code runs during the web build. The map SDK keeps its existing
manifest and shape paths.

For a new dataset, add its notebook and public table, then register the
primary table with a unique 12-character ID and its Arrow SHA-256.
Keep existing pins immutable. A changed extract needs a new ID or a
versioned publication that retains the previous bytes. Use
`CHECK_PUBLIC_DATA=1 pnpm --filter web exec vitest run test/dataset-notebooks.test.ts`
to replay the notebooks with uv and compare every result with its release.

## Local collections

Build the input from the repository root with
`pnpm --filter @models/pipeline` followed by the command below. Paths are
relative to `pipeline/dist/`. The [source guide](../pipeline/README.md)
describes downloads, checksums and coverage.

| Notebook | Command | Private input |
| --- | --- | --- |
| [National elections](local/general.notebook.md) | `fetch:backfill` then `build:elections` | `elections/general-elections-2016-2026.csv` and its provenance sidecar `sources.json` |
| [Minnesota](local/minnesota.notebook.md) | `build:mn` | `minnesota/minnesota.csv` |
| [Presidential and Senate archive](local/archive.notebook.md) | `build` with Git history containing `6e6b7bc` | `archive.csv` |

Supply the CSV for the `extract` input when you run the notebook. For example,

```sh
votermodels run datasets/local/minnesota.notebook.md --input extract=pipeline/dist/minnesota/minnesota.csv
```

Nothing is uploaded. Keep these inputs, notebooks and results private pending
redistribution and data review.

To check all three, build the inputs and run
`CHECK_LOCAL_DATA=1 pnpm --filter web exec vitest run test/dataset-notebooks.test.ts`
with uv installed. This runs the CLI's SQL engine on the local files,
checks coverage and validates the result storage limit.
