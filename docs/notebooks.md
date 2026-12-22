# Notebooks

A notebook is a private working document. Mix notes, SQL, Python and interactive
React views. A dataset supplies a table. An artifact is a view you can publish
on its own. You can start with any of the three.

## Try county clustering

1. Open [Notebooks](/notebooks), sign in and choose **Try county clustering**.
2. Open **Notebook options** (… beside the title), then **Worker setup**.
   Follow the build instructions from the Models repository root.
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
Stop it with Ctrl+C or revoke it in **Worker setup**. SQL and Python run
in a fresh Docker container on your device. The host stores saved source
and private Arrow results. A shared artifact can work when the worker is off.

## Write a notebook

Start in the **Notebook** tab. Select text to format it, type `/` to insert
a block or drag its grip to reorder it. Inline code is editable in place.
For a file preview, open **…** and choose the filename to edit the full
source in another tab. **Files** also opens the underlying `*.notebook.md`. Closing a source tab
keeps your draft. Edits save automatically. Cmd/Ctrl + S keeps the current revision.

Hover over or focus a block to reveal **Run** and **…**. Use Cmd/Ctrl +
Enter to run the SQL or Python block you’re editing. Click **…** or the
drag grip to see the language, change inputs, copy or hide code, and manage
the block. Choose **Open results** or **Open preview** in the same popover
to inspect a table or artifact beside the notebook. **Full screen** expands
the result and Escape restores the panels.
Web links and the execution graph also open in preview tabs.

Markdown determines reading
order. Block IDs and input names determine execution order. Moving a block
doesn't change its dependencies. Cycles are errors.

````markdown
+++
[inputs]
votes = "models/president-2024-county@medsl-v20"
+++

# Closest margins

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
Use **Run all** to load a directly attached dataset. Click the artifact
icon beneath the code to open it in the side panel. For an inline view,
choose **… → Show inline preview** on that block. Reloading resets this
choice. Open previews update automatically in the sandbox. SQL and Python run on request. A
targeted run also recomputes its upstream steps.

## Inputs and freshness

Choose a presidential release or enter the ID of a public CSV or JSON file
from [Datasets](/datasets?view=public). Give it an alias and select it under
**Inputs** on each block that uses it. The local worker reads the election
tables from the demo build and downloads public files without credentials.
CSV values start as strings. Use SQL casts when calculating with them.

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
`@latest` resolves the release when a run is requested. Today the available
county release is `medsl-v20` and each upload has one version.

## Share a result

- **Save private dataset** copies a result to a JSON upload. Change visibility
  in **Datasets** to let other people and notebooks use the copy.
- **Save private artifact** creates an editable TSX draft. If it uses a table,
  the draft includes a compressed copy of those rows. Publishing makes that
  data available to readers. Check the data before sharing. The whole draft
  must fit in 256 KiB.
- From a saved artifact's desktop editor, **Copy to notebook** creates a
  private notebook containing the TSX. Copies are independent. A later run
  won't change a published artifact or dataset.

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
