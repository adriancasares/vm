# @models/cli

Run a notebook on your computer without the web host or a worker. Use it for
notebooks marked `run = "local"`, which read large raw files, and to replay
any other notebook from local tables. It needs Node 22.18+ and uv.

From the models repository, after `pnpm install`

```sh
node packages/cli/src/main.ts run path/to/clean.notebook.md
```

From another repository, use the full path to `packages/cli/src/main.ts`.

**This runs notebook code as your user, with access to your files and the
network.** Only run notebooks you trust. There is no time limit. Libraries
are the ones in the [worker requirements](../../workers/local/requirements.txt).
A `requirements.txt` beside a `run = "local"` notebook adds more.

| Option | Meaning |
| --- | --- |
| `--input alias=file` | Supply a `datasets/` or `files/` input as `.arrow`, `.csv` or `.json`. Repeat for each one. The CLI never contacts the host. |
| `--out dir` | Write one Arrow file per result. The default is `.models/out/<notebook>/` beside the notebook, replaced on each run. Add `.models/` to `.gitignore`. |
| `--cache dir` | Keep raw downloads here. The default is `~/.cache/models/raw`. |
| `--check` | Compare results with `expected.json`. Exit nonzero on any difference or missing entry. |
| `--update` | Replace this notebook's entries in `expected.json`. |

Results are the tables computed by SQL and Python blocks, named `block` or
`block.output`. Inputs are not results. A notebook with only inputs has
nothing to run or check. `clear` blocks have no effect here.

## Raw files

`raw.json` sits beside the notebook and pins each `raw/<name>` input.

```json
{
  "votes.csv": {
    "url": "https://example.com/votes.csv",
    "sha256": "<64 hex characters>",
    "bytes": 9128515,
    "license": "CC0-1.0",
    "retrieved": "2026-12-23"
  }
}
```

A file is downloaded once and its size and hash are checked on every run.
A mismatch stops the run before any notebook code starts.

If a URL fails or its contents changed, the CLI tries our private copy in the
`models-raw` R2 bucket, named by SHA-256. That needs Wrangler's `personal`
login. See the [pipeline guide](../../pipeline/README.md#when-a-source-is-gone).

To read many similar files, pin a group. A cell that lists `raw/precincts`
receives the path of a directory holding these files.

```json
{ "precincts": { "files": { "al2022.zip": { "url": "…" }, "co2022.zip": { "url": "…" } } } }
```

## Expected contents

`expected.json` maps a notebook file name to its results and their contents
hashes. The hash is SHA-256 over UTF-8 lines, each ending in a newline. The first is
`[[column, type], ...]` using Arrow type names. Each later line is one row's
values as a JSON array. Use Python's `json.dumps` with separators `,` and `:`,
`ensure_ascii=False` and `allow_nan=False`. Row and column order matter.

This is unaffected by the Arrow library's file layout, so it differs from the
file hash that pins a dataset release. JSON has no dates, decimals, bytes or
NaN. Cast those columns to text or use null before checking them.

Run `pnpm --filter @models/cli typecheck` and `pnpm --filter @models/cli test`.
The test that executes a notebook is skipped when uv is missing.
