# Local notebook execution

Install [uv](https://docs.astral.sh/uv/) alongside the CLI. On the first run it
resolves Python 3.12, DuckDB, PyArrow, pandas and scikit-learn. A notebook with
`run = "local"` can add dependencies in an adjacent `requirements.txt`. The Bun
executable embeds the evaluator. It does not need the source checkout.

**Run only trusted notebooks.** Python and package installation run under your
user account with access to files, the network and environment. The working
directory is the notebook's folder. Treat `.models/` as private working data.

## Declaring inputs and outputs

- `local/path` reads a notebook-relative CSV, JSON array, Parquet or Arrow IPC
  file. CSV imports preserve text IDs. JSON inputs are limited to 32 MiB.
- Supply hosted inputs via the CLI resolver or an explicit `--input alias=file`.
  The cached override applies only while its declared reference is unchanged.
- In a local notebook `raw/name` gives a Python cell a `pathlib.Path`. Each
  entry in `raw.json` must pin one HTTP(S) file with `url`, `bytes` and
  `sha256`. The runner verifies its cache every time that input is run.
- SQL sees bound Arrow tables under their aliases. Python receives them under
  `inputs["alias"]`. Return a table with `output(table)`. A block declaring
  `outputs=["one","two"]` must call `output(table, "one")` and
  `output(table, "two")`. Later blocks can bind `id.one` or `id.two`.
- TSX is syntax checked only. The browser executes it in the preview sandbox.

## Results

A targeted run visits only the selected block and its dependencies. Unchanged
steps reuse saved Arrow files unless forced. Freshness considers declared code,
dependency bindings, table hashes and local input file metadata. It cannot
detect undeclared Python reads, network changes or time-based computations.
Force a refresh when these matter.

The CLI atomically replaces `.models/runs/<entry>/latest.json` as steps finish.
Per-run subdirectories keep run metadata and materialized tables. Tables that
a later run replaced are deleted. Failed
attempts keep the last good table available for inspection. A `clear` block in
a full run discards upstream intermediates whose last use preceded the marker.
Metadata and up to five sample rows (16 KiB budget) remain. A targeted run
can restore a cleared result. Removing the entire run directory discards
this notebook's cache and history.

To ensure the browser never treats a partial result as a complete table, a
view must bind a table that fits the 8 MiB browser preview limit. For larger
inputs, aggregate before displaying. Arrow outputs are separate from the
browser previews, so a large intermediate remains usable by SQL and Python.
