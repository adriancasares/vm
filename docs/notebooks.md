# Notebooks

A notebook is a Markdown file on your computer. Mix notes, SQL, Python and
interactive React views, run it with the `votermodels` CLI and publish what
you want to share. A dataset supplies a table. An artifact is a view you can
publish on its own.

## Explore a public dataset

Open [Datasets](/datasets) to search by title or ID. Each table has a
release page with a preview, Arrow download, versioned reference and the
notebook that made it. Copy the reference, for example
`datasets/USPres2024Co@1`, into an [input block](#inputs-and-freshness).

### Import several tables from one release

Paste a published notebook link into **Published dataset** and choose a table, or paste its exact reference. A version applies to the whole publication. Use the same ID and version to read several tables from one snapshot. The suffix is the case-sensitive block ID or `block.output` for a named Python output. Omit the suffix only when the publication has a default table.

```input id="units" ref="datasets/USPres2024Co@1/units"
```

```input id="votes20" ref="datasets/USPres2024Co@1/returns.y2020"
```

Named imports are available in the source build. With Homebrew CLI 0.0.4 or earlier, download the Arrow files and use local inputs instead. A pin identifies the version but cannot restore access to a withdrawn or superseded release.

Try [2024 presidential results](/p/USPres2024Co) with the
[county reference table](/p/USCounty2024). Join on `id` to keep the
reporting units aligned. See [coverage](/docs/data-availability) for gaps.

## Try county clustering

1. [Set up the CLI](../packages/cli/README.md) and open the example.

   ```sh
   votermodels open examples/notebooks/county-clusters/clusters.notebook.md
   ```

2. Choose **Run all** in the header. DuckDB joins the 2016, 2020 and 2024 presidential
   returns by reporting unit ID. Python groups the 3,104 shared units into
   six clusters using the two changes in margin. The map colors the groups.
   Every included unit has the same weight. The sample has
   [partial coverage](data-availability.md) and cannot give national totals.
3. Choose **More → Notebook files** and change `n_clusters=6` to `n_clusters=7` in `cluster.py`.
   Open **More → Execution graph**. Only the clusters and map should turn yellow. Run
   **clusters** again. A failed run leaves the last successful result visible.

## Fetch data with Python

**Notebook code runs with your access to files, credentials and the network.**
Only run code you trust. A Python cell can call `pandas.read_csv(url)` or use
`urllib.request`. For example, this reads the original MEDSL file
and keeps 2024 rows with reporting IDs as text.

```python
from urllib.request import Request, urlopen
import pandas as pd

url = "https://api.electiondata.dev/v1/county-president@2026-10-26.a942e8daa5/download/county-president.csv"
request = Request(url, headers={"User-Agent": "models-notebook/1"})
with urlopen(request, timeout=30) as response:
    votes = pd.read_csv(response, dtype=str)
output(votes[votes.year == "2024"])
```

Run the cell again to refresh the download. Upstream URL changes do not
automatically mark results stale.

## Preview and publish from a local folder

Start with the [Bun CLI setup](../packages/cli/README.md). Run `votermodels open`
to open your notebook in the browser. A preview shows your local files and latest results
alongside the usual Models map, controls and tables. A preview link only
works on the computer running the command.

The browser workspace edits the files in the folder.
The first time, the CLI asks whether you trust the project. Use `--read-only`
to look without letting the browser change or run anything. For example, from
the repository root run

```sh
./packages/cli/votermodels open examples/notebooks/texas-swing/weights.notebook.md --env local
```

Use **Files** for the Markdown entry or edit prose and cells in place.
Changing the title writes the notebook’s TOML title. Editing a linked cell
updates its SQL, Python or TSX file. The editor saves changes on this computer
automatically. Cmd/Ctrl + S saves immediately. Rich edits can normalize
Markdown and TOML formatting. Fix invalid Markdown in **Files** before saving.
Use a filesystem editor to create files or link new local sources.

Changes made outside the browser load automatically when the draft is clean.
If both editors changed the notebook, saving pauses. Choose **Files → Download
source** to keep a ZIP of the browser draft, then **Reload from disk** to use
the external edits. Restart the CLI if editing is disconnected. Stopping
the CLI removes the editing permission. Only pair browsers you trust.

**Run all** and individual block runs use this computer. Only run
code you trust. It runs with your access to files and the network. **Verify**
repeats the notebook in a clean folder and compares output hashes.

To check an artifact's appearance from a script or coding agent, try the
experimental [`votermodels screenshot`](../packages/cli/README.md#save-a-picture-of-an-artifact)
command. It saves a PNG of an artifact with your latest local results.

## Publish from your computer

Run `votermodels open`, sign in and choose **Publish**.
Pending browser edits save to disk first.

Start with **Select a page**. The next steps depend on your choice.

- **Create a new page** for a separate link. In **Choose how to share**,
  set the title, visibility and full notebook access. **Show first** lets
  you open the notebook, a visualization or a dataset. New pages default
  to Private with full notebook access unless you specified different
  settings in the CLI. Choose **Review** to confirm your choices.
- **Select an existing page** to go straight to confirmation. Updates keep
  the opening view and current settings. To change the title, visibility or
  access, open **Sharing settings** and choose **Apply changes**. Back
  discards those edits. After publishing, the receipt shows the updated
  page and its link.

At confirmation, check the page and its audience. New, changed and deleted
files and tables appear first, followed by unchanged and excluded items.
Deletions affect only this page. Hover over, focus or tap an included item
to inspect source or sample rows. Upload starts when you choose **Publish
privately**, **Publish unlisted** or **Publish publicly**.

**Full notebook** lets readers inspect all the code, inputs and calculation
steps and download the source. For example, select a map under **Show first**
and leave the checkbox checked. Your link opens the map. Readers can follow
**Other pages → Full Notebook** to see how you made it.

Clear the checkbox to share **Results only**. What readers get depends on
the opening view.

| Opens on | What readers get with Results only |
| --- | --- |
| Notebook | Notes, visualization code, the data behind each visualization and final tables. |
| Visualization | The selected visualization, its source code and its input table, if any. |
| Dataset | Just the selected table. |

Readers can download every row and column of each included table. Anyone
with the link can open an unlisted page. Public pages can also appear in
discovery. Only you can open a private page.

**Verified locally** appears in review when the CLI has matched the full
notebook’s outputs in a clean replay. Verification adds no files. Use
`votermodels publish --mode reproducible` to require a matching replay.

Keep large raw inputs local and share a derived table with Results only.
Raw inputs and cleared results cannot be included in a full release. The
combined Arrow budget is 25 MiB. Source has a separate 1 MiB budget, at
most 50 files and 256 KiB per file. A view can bind one table.

### Update a page

The page is a read-only snapshot that works after you stop the CLI.
Use **View page** or copy its link. Keep editing the original files
locally. To edit in the browser, run `votermodels open` and
click the prose. For unsupported formatting, use **Edit Markdown** in place.

After publishing, the CLI records the destination in `models.toml` beside the
notebook. Keep this file with your project to reuse links across computers.
Each `[[publications]]` entry identifies the notebook filename, site, release
ID and optional result. Keep unlisted IDs private. A private preview and
a public report can use the same notebook with different settings and links.
Publishing an update to one leaves the other unchanged.

In the browser you used to publish, **Edit** on a page takes you back to the
local notebook while the CLI is running. **My Library** lists everything you
published. The site has no editor of its own.

## Run a large notebook locally

Some notebooks clean large raw files. Mark one with `run = "local"` in its
front matter to read `raw/` inputs and add Python dependencies.

Run it from a checkout with the [votermodels CLI](../packages/cli/README.md).

```sh
node packages/cli/src/main.ts run path/to/clean.notebook.md --check
```

The CLI downloads each raw file once, checks it against `raw.json` and writes
Arrow tables to your computer. `--check` compares their contents with
`expected.json`. Nothing is uploaded. The code has
your access to files and the network. Only run notebooks you trust.

## Write a notebook

Start in the notebook. Select text to format it, type `/` to insert
a block or drag its grip to reorder it. Inline code is editable in place.
For a linked file, open **…** and choose the filename to edit the full
source in the side panel. **More → Notebook files** also opens the underlying
`*.notebook.md`. Edits save to disk automatically.

Hover over or focus a block to reveal **Run** and **…**. Use Cmd/Ctrl +
Enter to run the SQL or Python block you’re editing. Click **…** or the
drag grip to see the language, change inputs, copy or hide code, and manage
the block. Choose **Open results** or **Open preview** in the same popover
to inspect a table or artifact beside the notebook. **Full screen** expands
the result and Escape restores the panels.
Web links and the execution graph open in the same side panel. Choose **Back to results** to return to the preview.

Markdown determines reading
order. Block IDs and input names determine execution order. Moving a block
doesn't change its dependencies. Cycles are errors.

````markdown
# Closest margins

```input id="votes" ref="datasets/USPres2024Co@1"
```

```sql id="close" inputs=["votes"]
SELECT id, margin FROM votes
WHERE total > 0
ORDER BY abs(margin)
LIMIT 20
```

```python id="summary" inputs=["close"] src="./summary.py"
```
````

In `summary.py`, use `inputs["close"]` to read the Arrow table.
Call `output(table)` with a PyArrow table or a pandas DataFrame. For example,
`output(inputs["close"].slice(0, 5))` keeps five rows. You can put the code
inside the fence instead by removing `src`. The same names and inputs work
either way. The [format guide](../packages/notebook/README.md) covers named
outputs, aliases and block metadata in TOML.

For a TSX block, bind one table under **Inputs**, import `selectedTable`
from `@models/data` and call `await selectedTable()` inside an async function.
See the [map example](../examples/notebooks/county-clusters/map.tsx).
If the last step in
execution order is an artifact, its preview opens automatically in the side
panel when the run succeeds. Choose **Show** on any artifact to open it
individually. Open previews update automatically in the sandbox.

**Run** always executes the selected SQL or Python cell. It reuses saved
upstream tables when their code, dependencies and input versions are current.
The CLI recomputes missing or stale tables as needed. For example, editing
`cluster.py` and running **clusters** reuses **features**. Changing
`features.sql` causes both cells to run.

Changes at an external URL are invisible to the planner. Run the cell that
fetches the URL to refresh it, or choose **Run all** to recompute everything.

## Inputs and freshness

Each dataset has an input block. In older notebooks, inputs declared in the
header appear after the opening text and become blocks in the file on save.

Type `/input` on an empty line. Choose a name, then **Apply input**.
Open the consumer’s block menu and check the name under **Inputs**.

- **Published dataset** accepts a title search or a link copied from
  [Datasets](/datasets). Choosing a result pins its version.
  Use **Change** to move to a newer version.
  Search for **presidential** for county results or **reporting units** for county names.
- **Local file** is a CSV, JSON, Parquet or Arrow file in the notebook folder.
  Write its reference in the Markdown, for example `ref="local/votes.csv"`. CSV cells
  start as strings. Cast them in SQL before doing arithmetic.
- **Allowed domain** records a source for readers. It grants no network
  access and has no effect on freshness.

The CLI downloads published datasets anonymously and caches them. Supply a
private table with `votermodels run --input alias=file`. If a publisher
withdraws a dataset, new downloads fail even for a pinned version.

Open **Execution graph** to see the status of every block. The notebook highlights stale and blocked results.

- **Uncomputed** means the block has no successful output yet.
- **Current** means the last result matches the upstream code and input versions.
- **Stale** means an upstream step or input changed, or its version cannot be
  verified. You can still inspect the older output.
- **Blocked** means a dependency is unavailable or the plan is invalid.
  Check the source paths and the dataset version.

## Free up space

Results stay in `.models/` beside the notebook. Type `/clear` on an empty line
to add a **Free up space** block after the last use of a large table. For
example, if a SQL cell aggregates precincts into counties, insert the block
after that cell. Runs then drop the saved precinct table and keep a small
sample. Final tables and direct inputs to any artifact are kept. Run a
cleared cell by itself to save its output again.

A release can hold **25 MiB** of Arrow tables. Cleared results cannot be
included in a full release.

## Share a result

[Publishing](#publish-from-your-computer) always starts from the CLI. Choose
where readers should land.

- **Notebook** shares the document and gives you a separate link to every
  artifact and table. All those links grant access to the same published
  notebook.
- **Visualization** opens an interactive view. **Dataset** opens a searchable,
  downloadable table that other notebooks can use as an input. Publish
  either separately for its own audience, title and version history.

For a notebook published at `/m/report-a8Kx3mPq9zRt`, the link
`/m/map-a8Kx3mPq9zRt` opens the `map` artifact and
`/m/counts-a8Kx3mPq9zRt` opens the `counts` table. The name before
the ID is case-sensitive. If it no longer matches a result, the link opens
the notebook. Choose a view under **Other pages** beside the title, then
choose **Copy link**.

Readers can download every included row and column. Aggregate or remove
sensitive fields in a separate block and share only that result.

Use **More → Notebook files** on a published notebook to inspect or download
its source. Owners can choose **More → Previous version**, then
**More → Restore** to reissue an older snapshot to the current audience.
Your local files stay as they are. To make a page private, publish an update
with **Private** under **Sharing settings**. Downloaded copies remain available.

To get the whole folder, choose **More → Download notebook and data**, or use
the page's link in a terminal:

```sh
git clone https://votermodels.com/m/report-a8Kx3mPq9zRt.git
# or, without Git
curl -fL https://votermodels.com/m/report-a8Kx3mPq9zRt.tar.gz | tar xz
```

The folder has the notebook, its code, input tables in `data/` and computed
tables in `results/`. Inputs point at the local copies, so `votermodels run`
works in the folder. A release that shares only the final result contains
just that result. Private releases download only in a signed-in browser.

A clone is read-only and holds one commit, the current release. Each new
release replaces that commit, so `git pull` can't merge it. Run `git fetch`,
then compare with `git diff origin/main` or discard your changes and update
with `git reset --hard origin/main`.
