# Notebooks

A notebook is a private working document. Mix notes, SQL, Python and interactive
React views. A dataset supplies a table. An artifact is a view you can publish
on its own. You can start with any of the three.

## Explore a public dataset

Open [Datasets](/datasets) to search by title or ID. Each table has a
release page with a preview, Arrow download, versioned input and notebook.
On a dataset page, choose **More → Use in new notebook** to start with
the result. Choose **Remix** to copy the shared source and frozen inputs
into a private notebook.

Try [2024 presidential results](/p/USPres2024Co) with the
[county reference table](/p/USCounty2024). Join on `id` to keep the
reporting units aligned. See [coverage](/docs/data-availability) for gaps.

## Try county clustering

1. Sign in, open [Import notebook](/notebook?import) and choose **Try county clustering**.
2. Choose **Connect compute** or open **Notebook options** (… beside the title), then **Worker setup**.
   Choose Docker or native Python and follow the setup instructions from the repository root.
   Choose **Register worker** and copy the token. Run the command shown
   and paste the token at the terminal prompt. Keep the terminal open. One
   worker serves all your notebooks and reconnects after interruptions.
   See [personal worker setup](../workers/local/README.md).
3. Choose **Run all** in the header. DuckDB joins the 2016, 2020 and 2024 presidential
   returns by reporting unit ID. Python groups the 3,104 shared units into
   six clusters using the two changes in margin. The map colors the groups.
   Every included unit has the same weight. The sample has
   [partial coverage](data-availability.md) and cannot give national totals.
4. In **Files**, change `n_clusters=6` to `n_clusters=7` in `cluster.py`.
   Open **Execution graph**. Only the clusters and map should turn yellow. Run
   **clusters** again. A failed run leaves the last successful result visible.

Only run notebooks you trust. The worker accepts requests for any notebook
in your account while running, including requests by agents you've authorized.
Stop it with Ctrl+C or revoke it in **Worker setup**. The host stores saved
source and private Arrow results. A shared artifact can work when the worker is off.

## Fetch data with native Python

Launch your [personal worker](../workers/local/README.md#native-python)
with `--native` to run Python directly on your computer. **This gives
notebook code your access to files, credentials and the network.** Only
run trusted code. Add `--notebook ID` to limit the worker to a particular
notebook. Docker remains the default and runs offline.

A native Python cell can call `pandas.read_csv(url)` or use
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
automatically mark results stale. Publish a new private dataset version
to update notebooks that follow the latest release.

## Preview and publish from a local folder

Start with the [Bun CLI setup](../packages/cli/README.md). Run `votermodels open`
to open your notebook in the browser. A preview shows your local files and latest results
alongside the usual Models map, controls and tables. A preview link only
works on the computer running the command.

You can edit the folder from the same browser workspace as a private notebook.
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
steps and fork the shared work. For example, select a map under **Show first**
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

In the browser you used to publish, **More → Open local notebook** takes you back
to the local preview while the CLI is running. Older publications may still
have a separate hosted draft in My Library.

## Run a large notebook locally

Some notebooks clean large raw files or take longer than a worker allows.
Mark one with `run = "local"` in its front matter. In a hosted draft, **How to run locally** and individual
block runs explain how to use the CLI.

Run it from a checkout with the [votermodels CLI](../packages/cli/README.md).

```sh
node packages/cli/src/main.ts run path/to/clean.notebook.md --check
```

The CLI downloads each raw file once, checks it against `raw.json` and writes
Arrow tables to your computer. `--check` compares their contents with
`expected.json`. Nothing is uploaded. As with a native worker, the code has
your access to files and the network. Only run notebooks you trust.

## Write a notebook

Start in the notebook. Select text to format it, type `/` to insert
a block or drag its grip to reorder it. Inline code is editable in place.
For a file preview, open **…** and choose the filename to edit the full
source in the side panel. **Files** also opens the underlying `*.notebook.md`. Closing the panel
keeps your draft. Edits save automatically. Cmd/Ctrl + S keeps the current revision.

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
Use **Run all** to load a directly attached dataset with your worker.
**Show artifact** opens a standalone view without connecting a worker. If the last step in
execution order is an artifact, its preview opens automatically in the side
panel when the run succeeds. Choose **Show** on any artifact to open it
individually. Open previews update automatically in the sandbox.

**Run** always executes the selected SQL or Python cell. It reuses saved
upstream tables when their code, dependencies and input versions are current.
The worker recomputes missing or stale tables as needed. For example, editing
`cluster.py` and running **clusters** reuses **features**. Changing
`features.sql` causes both cells to run.

Changes at an external URL are invisible to the planner. Run the cell that
fetches the URL to refresh it, or choose **Run all** to recompute everything.

## Inputs and freshness

Each dataset has an input block. In older notebooks, inputs declared in the
header appear after the opening text and become blocks in the file on save.

Type `/input` on an empty line. Choose a name, then **Apply input**.
Open the consumer’s block menu and check the name under **Inputs**.

- **Private file** lets you upload a CSV or JSON file or reuse one from
  [Files](/files). The same file can belong to multiple notebooks. CSV cells
  start as strings. Cast them in SQL before doing arithmetic.
- **Published dataset** accepts a title search or a link copied from
  [Datasets](/datasets). Choosing a result pins its version. **Follow latest**
  resolves a version at the start of each run. A later release can make a
  result stale without changing its saved bytes.
  Search for **presidential** for county results or **reporting units** for county names.
- **Allowed domain** records a source for readers. It grants no network
  access and has no effect on freshness.

By default, **Run all** freezes each input and computed table. You can
[clear intermediate tables](#free-up-space) to save space. A targeted
run can skip unrelated branches. The worker downloads only the tables authorized
for the running job. If a publisher withdraws a dataset, other accounts lose
access on future runs, even if they pinned that version.

Open **Execution graph** to see the status of every block. The notebook highlights stale and blocked results.

- **Uncomputed** means the block has no successful output yet.
- **Current** means the last result matches the upstream code and input versions.
- **Stale** means an upstream step or input changed, or its version cannot be
  verified. You can still inspect the older output.
- **Blocked** means a dependency is unavailable or the plan is invalid.
  Check the file's visibility, source paths and version. An offline worker
  is shown separately. A queued job can wait for it.

**Run history** in **Notebook options** lists saved revisions, resolved inputs
and Arrow downloads. Choosing
`@latest` resolves the release when a run is requested. Older presidential inputs such as
`models/president-2024-county@medsl-v20` still resolve to the same table.
The host supplies it directly. No local dataset build is required.

## Free up space

Each notebook can keep **25 MiB** of Arrow results on the server, including
snapshots of inputs. Check usage in the header or **Notebook options**.
A successful **Run all** replaces the previous results. Running one cell
replaces its recomputed tables and keeps unrelated results. Failed runs
leave existing results in place. Run history keeps timings and input versions
after downloads are cleared. Original uploads and published versions have
separate storage.

Type `/clear` on an empty line to add **Free up space**. Place the
button after the last use of a large table. For example, if a SQL cell
aggregates precincts into counties, insert the block after that cell.
It can clear the precinct snapshot and keep the county totals.

- Click **Free up space** to see which saved tables would be removed and how
  much space they use. Confirm to clear those copies without a worker.
- **Run all** automatically skips saving the listed intermediates. A table
  qualifies when its producer and every direct consumer are above the
  block. Final tables and direct inputs to any artifact are kept.
- Expand a cleared result to see its last row count, column names and
  types when the worker supplied them. Very wide schemas may be omitted.
- Run a cleared cell individually to save its output again. This requires
  access to its inputs. A recomputed result can differ from the old one.
- For a complete publication, choose **Run all and keep intermediates once**
  in **Notebook options**. All the tables together must still fit in 25 MiB.

## Share a result

Open **Publish** in the notebook header and choose where readers should land.

- **Notebook** shares the document and gives you a separate link to every
  artifact and table. All those links grant access to the same published
  notebook. Use **Copy link** next to the result you want to show.
- **Artifact** opens an interactive view. **Dataset** opens a searchable,
  downloadable table that other notebooks can use as an input. Publish
  either separately for its own audience, title and version history.
  You can also start from **Publish artifact** or **Publish dataset** on a result.

For a notebook published at `/m/report-a8Kx3mPq9zRt`, the link
`/m/map-a8Kx3mPq9zRt` opens the `map` artifact and
`/m/counts-a8Kx3mPq9zRt` opens the `counts` table. The name before
the ID is case-sensitive. If it no longer matches a result, the link opens
the notebook. Choose a view under **Other pages** beside the title, then
choose **Copy link**. The editor lists links under **Publish → Your releases**.

In a hosted draft, choose what to include for a separate artifact or dataset.

- **Final result only** shares a frozen table for a dataset. For an artifact
  it shares the visualization source and its frozen input, if any.
- **Entire notebook** includes notes, code, referenced source files and all
  materialized tables, including frozen copies of private inputs. Unrelated
  repository files and the Git import record stay private.

Review the tables before approving a public or unlisted link. Readers can
download every included row and column. Aggregate or remove sensitive fields
in a separate block and share only that result. Unlisted links work for
anyone with the link. Choose **Private** to keep the release to yourself.

The working notebook stays private. **Open notebook** in the focused artifact
editor returns to the same document. Saving or running never updates a release.
Choose **Manage** then **Update published version**, or select several
publications to update with their existing sharing settings. Review the outcome
of each update. One failure does not undo other successful updates.

Use **Files** in the notebook reader to inspect the published source or
download it. Choose **Remix** to make an editable copy.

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
Viewing a release works with the worker offline. Owners can choose
**More → Previous version**, then **More → Restore** to reissue an older
snapshot to the current audience. Restoring leaves the working draft alone.
**Withdraw** makes a publication private.
Existing forks, downstream snapshots and downloaded copies remain available.

## Work with Git and agents

Open **Notebook options** for imports and agent access. No project is
required. Import a local checkout or enter a public GitHub
repository and a branch or commit. Pick one notebook path in the monorepo,
review the files and import. Relative paths can reach shared files inside
the repository. **Check for GitHub updates** lets you review a fresh copy
before replacing working files. The header shows how many files differ from
the imported commit. This workflow doesn't push changes to GitHub. Use a local checkout for private repos.

Choose **Download source** in **Files** to take your edits back to Git.
The ZIP preserves repository paths and includes unsaved text. It omits
run results and the editor's GitHub origin file. Extract into a separate
directory and review the diff before copying files into your checkout.

To work on notebooks from Claude or ChatGPT, connect Models in
[Agent access](/agents) and tick **Also allow notebooks** when you approve
the connection. Then paste a notebook's URL or ask for one by name. The agent
edits your files, runs cells on your worker and reads the results. Keep the
worker running. An open page offers to load the agent's revision. Reconnect
if you approved Models before this option existed.

For a single notebook, **Agent access** issues a one-hour MCP token for this notebook. Read access
is included. Grant editing, reading runs and results, and requesting runs
on the selected worker independently. The token doesn't publish anything.
Revoke all notebook tokens in the same panel. If an agent saves a newer
revision, you can decide when to replace your local edits.
