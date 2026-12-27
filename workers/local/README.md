# Notebook compute

These files run the SQL and Python blocks of a notebook on your computer.
The CLI's [offline checks with Node](../../packages/cli/README.md#offline-checks-with-node)
start them with `uv`. The Bun executable embeds its own
[evaluator](../../packages/cli/bun/runner/README.md) instead. Nothing here contacts the Models site or keeps running after a command ends.

| File | Role |
| --- | --- |
| [compute.py](compute.py) | Runs SQL in DuckDB and Python blocks, then checks and encodes each output table. |
| [run_local.py](run_local.py) | Reads the CLI's plan, resolves local paths and runs its steps through `compute.py`. |
| [requirements.txt](requirements.txt) | Pinned Python packages for both. |

**Code runs as your OS user** and can read local files and credentials, change
files and access the network. Only run notebooks you trust.

Each run starts clean. SQL aliases point to the declared Arrow inputs.
A SQL block returns one table. Python gets an `inputs` dictionary of PyArrow
tables and calls `output(dataframe)`, or `output(table, "name")` once for
each named output.

CSV values stay strings, including leading zeroes. Cast numeric columns
explicitly in SQL. JSON must be a nonempty array of flat records with matching
keys and compatible types within each column.

`pnpm --filter @models/cli test` runs these files through the CLI and needs uv.
`CHECK_PUBLIC_DATA=1 pnpm --filter web exec vitest run test/dataset-notebooks.test.ts`
replays the [public dataset notebooks](../../datasets/README.md) with them.
