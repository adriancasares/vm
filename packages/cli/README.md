# @models/cli

## Preview and publish with Bun

Install uv for SQL and Python. The pinned Bun that compiles the executable
comes with `pnpm install`.
From the repository root, run `pnpm install --frozen-lockfile`. For local
development, start the [web host](../../apps/web/README.md) in one terminal
with `pnpm --filter web db:migrate:local` and `pnpm --filter web dev`.
In a second terminal run

```sh
pnpm --filter @models/cli compile
cli=./packages/cli/votermodels
file=examples/notebooks/texas-swing/weights.notebook.md
"$cli" run "$file" --env local --verify
"$cli" publish "$file" --env local --mode reproducible --dry-run
"$cli" dev "$file" --env local --allow-edit --allow-run --allow-publish
```

Open a printed `/notebook/local/…` notebook or block link to pair this browser. Keep these
links private. Each notebook has one invitation per command, shared by
its block links. It is single-use and expires after ten minutes. The browser
removes the invitation from the address bar and remembers this notebook.

If you open a bookmark on an unpaired browser profile, or the invitation has
expired, select **Request pairing code**. Look in the terminal running
`votermodels dev` for this notebook. Check the site and project, enter the eight
digits in that browser, and select **Connect**. The code works once, expires
after two minutes and allows five guesses. You can request a new code after
30 seconds. The latest code replaces the previous one. The terminal prints
the code on stderr. Ignore requests you didn't initiate.

With recent work on the Explore page, select **Find local notebooks** to
list every notebook this CLI is serving, including ones you haven't paired.
The daemon shares only their preview routes with the site. Opening an unpaired
one still asks for a code. Restart older `votermodels dev` sessions to use this.

Keep the CLI running on the same computer as the browser. A preview URL
doesn't share your notebook with other people. Share the published release URL.

**Only use trusted notebooks.**
Run and Verify execute code on your device with your access to the filesystem
and network. Omit all three permissions for a read-only preview. Keep the command open
while using the preview. Stop it with Ctrl+C to revoke that terminal's grants.

### Edit from the browser

Start `votermodels dev path/to/study.notebook.md --allow-edit` to let paired
browsers save Markdown and linked SQL, Python and TSX files back to disk.
A directory grants access to each notebook it serves. Only enable editing
for a trusted browser profile. A second terminal can add permissions until
it disconnects. Restart older preview daemons before using this flag.

Editing, running (`--allow-run`) and publishing (`--allow-publish`) are
independent. Edits use the paired loopback connection. Each save checks
the contents of the entry and linked sources against the loaded revision.
If another editor changed them, reload or reconcile the drafts first.
Each changed file is replaced atomically. A batch of files is not a
filesystem transaction.

Editing text or moving paragraphs leaves the current table and artifact
open. The CLI checks saved result files for changes before reading the
full rows again. Restart running `votermodels dev` sessions after upgrading
to use this optimization.

Use a filesystem editor to create or link new files and local inputs.
Removing a block leaves its linked file on disk. The browser can edit
up to 50 existing source files totaling 1 MiB, 256 KiB each. Linked
sources must be inside the notebook directory, outside hidden directories
and cannot be symlinks or hard links.

### Choose a destination

Use the same flag for `run`, `dev` and `publish`. Press Ctrl+C in all open
preview and publication terminals before switching environments.

| Flag | Browser, dataset downloads and publication |
| --- | --- |
| `--env local` | `http://localhost:2700` with a local account and local storage |
| `--env production` | `https://votermodels.com` with Google sign-in and live storage |

There is no separate staging deployment. The CLI rejects `--env staging`.
Omitting the flag uses `MODELS_ORIGIN` if set to either URL, otherwise
production. Computation always runs on your machine. The folder keeps
the last run across environments, so rerun with the destination flag to
resolve its dataset pins before publishing. Browser pairing, sign-in and
release history are separate for each site.

The current daemon uses a per-user Unix socket
and one loopback port, 47834. Allow local network access in the browser.
Pairing is tied to the browser profile and the local file, independent of
the signed-in Models account. To revoke all remembered pairings, stop
all CLI sessions and delete the `.grant` files in `~/.models/preview/`.
Use separate profiles on shared machines.

- `dev` also accepts a directory of notebooks. Stable preview IDs live in
  `.models/preview.json`. Ignore the whole `.models/` directory in Git. It
  includes local input paths, cached data, runs and verification records.
- `run` resolves pinned public datasets like `datasets/USCounty2024@1`
  anonymously. Supply other tables with `--input alias=path`. Use
  `--target counties` to run just that block and its dependencies, `--force`
  to bypass result reuse, or `--verify` for a fresh whole-notebook replay
  with declared files. A replay checks local results, without server attestation.
- `publish --dry-run` lists included files, bytes and omitted tables locally.
  Remove `--dry-run` to open the browser review. The default is a private
  presentation. Use `--target swing` to open on a visualization or
  `--target counties` to open on a dataset. Add `--mode full` to include
  the whole notebook behind that result. Without it only the selected result
  and its dependencies are shared. Use `--mode reproducible` to require
  a matching local replay or `--visibility unlisted` for link sharing. The browser
  uses the signed-in account. No account token is stored by the CLI.
  Use `--json` for machine-readable output from run or publish.
- With publishing enabled, the browser can record successful publications
  in `models.toml` beside the notebook. Each `[[publications]]` entry contains
  the notebook filename, site origin, release ID and optional block or output
  target. Multiple entries may share a target. Keep the file with the project
  to reuse destinations on another computer. It contains no credentials.
  Review IDs before sharing the file, especially for unlisted releases.

See the [notebook guide](../../docs/notebooks.md) for sharing modes, size
limits and versioning. The [Texas example](../../examples/README.md)
uses real tables, a TSX map and controls from the existing SDK.

### Updates

Before each command, a compiled CLI reads `https://votermodels.com/cli.json`.
If a newer version is suggested, it asks whether to update with Homebrew, then
runs your command with the new version. Saying no hides the question for a day.
Scripts and installs from outside Homebrew get a one-line notice instead, and
`--json` gets none. Versions that are no longer supported stop with an error
until updated. Offline, the last answer applies. `--help` and `--version`
always work. The request carries no information about you or your notebooks.

### Save a picture of an artifact

**`votermodels preview` is experimental.** Its options and output may change, and
it relies on a browser API that Bun also marks as experimental.

Use it to check how an artifact looks without opening a browser, for example
from a coding agent.

```sh
"$cli" run "$file" --env local
"$cli" preview "$file" --env local --target swing --param "weights=2016 votes" --json
```

It compiles the artifact on this computer, opens the chosen host in a hidden
browser and passes in the code and the one table named in `inputs`. The
artifact runs in the same sandbox as on the site. Nothing is uploaded and no
pairing or sign-in is needed. The command needs a connection to the host.

| Option | Meaning |
| --- | --- |
| `--target` | The artifact to show. Optional if the notebook has only one. |
| `--out` | Where to save the PNG. The default is `.models/screenshots/` beside the notebook. |
| `--size` | The visible area, 900x700 by default. Taller artifacts are cut off. |
| `--param` | Set a control, such as `year=2024`. Repeat for each one. |
| `--wait` | Extra seconds before the picture, for data that loads after the artifact appears. |
| `--browser` | `webkit` is built into macOS and the default there. Other systems use an installed Chrome, Chromium or Edge. |
| `--json` | Print the path, error, console messages, controls and warnings. |

A failed artifact prints its error, exits with status 1 and saves no picture.
The command waits for the picture to stop changing, so check for a loading
message before trusting it. Private datasets need a local copy from
`votermodels run --input`. Live market prices show as unavailable. Requests to
other sites are blocked, as they are after publishing.

See [Releasing the CLI](release/README.md) for signed builds and Homebrew.

## Offline checks with Node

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
The Bun tests need uv. `pnpm --filter @models/cli smoke` compiles the executable
and runs it from an empty folder, as an installed copy would. CI runs all three.
