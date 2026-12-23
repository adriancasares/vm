# Dataset notebooks

Open **Import from GitHub or a folder** in the Models notebook library and
select this directory. Choose a `.notebook.md` entry and review its source.
These notebooks run on the [personal worker](../workers/local/README.md)
with network access disabled.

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

On **extract**, choose **Change → Private file**, upload just the CSV, keep
the alias and choose **Apply input**. This replaces the `LocalExtract`
placeholder with your file ID. Uploading stores a private copy on the host.
Use a local host for these collections. Choose **Run all**. The **returns**
table can be saved as a private dataset from **Publications**. Keep these
inputs, notebooks and results private pending redistribution and data review.

To check all three without uploading, build the inputs and run
`CHECK_LOCAL_DATA=1 pnpm --filter web exec vitest run test/dataset-notebooks.test.ts`
with uv installed. This runs the worker's SQL engine on the local files,
checks coverage and validates the result storage limit.
