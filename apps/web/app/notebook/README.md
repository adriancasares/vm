# Notebook editing

The [portable Markdown notebook](../../../../packages/notebook/README.md) is
the main page. Choose **Files** in its header to open the entry or supporting
source in the side viewer, even if the draft has syntax errors. Edits appear
in the notebook as you type. Closing the viewer keeps edits in the draft.

Edit the title directly above the document. Click the title in the top bar
to jump back to it, then press Enter to return to the body. Renaming a
notebook leaves its heading in the Markdown intact. Each notebook has a state avatar in
the library, on the page and in the browser tab. Click the avatar above the
title to choose a state, color, hat and expression, then choose **Save avatar**.
Choose **Reset** and save to restore the original avatar. Renaming a notebook
keeps its avatar, and changing the avatar leaves source revisions untouched.

[Edits save automatically](draft.ts) about a second after you stop typing.
Autosaves within ten minutes share one revision. Cmd/Ctrl + S, a run or an
import keeps the current one. If a save fails, the header offers **Save** and
the editor retries. If another session saved first, autosave pauses until you
load its revision.

A notebook imported from GitHub shows how many files differ from the imported
commit. Choose the count to list them. The comparison uses fingerprints
recorded at import. Import a notebook again if its `.models-origin.json` has no
`files` list.
It doesn't check for newer commits or push.

The [editor panels](../editor/Panels.tsx) always open with just the notebook.
A run started in this tab opens its result when it finishes. **Run all** shows
the last available result in execution order. If the final step is an artifact,
its preview opens automatically, even on the first run. Runs from other tabs and earlier
visits can update inline tables without opening the viewer.
Files, the **Execution graph**, results, artifacts and web links share the
full-height viewer on the right. It starts at 33% of the window width.
Drag the left edge or focus it and use the arrow keys to resize the panels.
The width stays the same as you switch items or reopen the viewer in this
notebook. Double-click the edge to reset it. On phones, the viewer appears
below the notebook. Choose **View data** to inspect a preview’s input table.
**Back to results** restores the interactive preview. Escape closes the viewer at any width.

The viewer keeps its current item while you focus or edit other cells.
Use **Run**, **Show** or the result footer to select a different result.
A file or result highlights the corresponding block. Open a file, graph or link over a result and use **Back to results**
to return. Closing the viewer keeps your edits.

**Notebook options** (… in the header) contains editing commands,
revision information, run history, worker setup, agent access and imports.
For a hosted notebook, **Connect compute** opens worker setup when no worker
is selected. **Run all** uses the selected worker. A standalone artifact
offers **Show artifact** and needs no worker. A local-only recipe explains
how to run it with the CLI.

[Publishing from the CLI](../../../../docs/notebooks.md#publish-from-your-computer)
creates a read-only version. In the publishing browser, the owner can
choose **Edit** to return to the editor. Opening a publication
never probes the CLI.

## Document

Start typing in a new notebook or click below the last line or between two
code cells to write. Clicking between prose and code leaves the document
unchanged. Select prose to format it with the Bubble toolbar. Type `/` on an empty
line to insert a block. Hover over a block to reveal its grip, then drag to
move it or click for actions. Alt/Option + Shift + ↑ or ↓ moves a text
block from the keyboard. Backspace at the start of a heading keeps its
words as a paragraph. The [playground](../../../notebook-playground/README.md)
shares these controls and lets you compare toolbar modes.

Code cells show the language and block ID. Long cells start with four lines.
Click in the code to edit it in place. The cell stays expanded while you
inspect its results and folds when you switch to another cell. To compare
cells, expand one with its header chevron. It stays open until you click
the chevron again. Edits to a linked cell update the original file and every
cell that shares it. Use the block menu to open that file separately.

Hover over the code or Tab to the play button to reveal it. **Run** executes
SQL or Python. **Show** opens an artifact in the viewer and runs its inputs
first if needed. Cmd/Ctrl + Enter does the same from the code editor.
On touchscreens the play button stays visible.

Click **…** or the drag grip to open the block popover. It shows the
language and inputs. Open a linked file, copy the complete source, hide
or show code, or use the bottom row to duplicate, move or delete the block.
Duplicating a file-backed block keeps the same file reference.

The cell footer shows the run phase, elapsed time and **Cancel**. For
**Run all**, progress starts at the first compute cell and follows the active
step. A completed run briefly shows the total time in the footer.

A hollow circle marks a cell that hasn't been
run or shown yet. A check marks current results once the table loads or
the sandbox reports a live artifact. A clock and **Stale**
indicate that code or inputs have changed. The footer also shows when a cell
is running, blocked or failed. Previous results stay available until their
replacements load. An error appears in the cell that raised it until a later
run settles. Errors from before the first step appear above the notebook.

Use **Reset notebook results** beside **Run all** to clear displayed tables,
previews and run errors. The browser remembers the reset for this notebook.
Source files, prose, undo history and downloads in **Run history** stay intact.
New runs show their results as usual.

Type `/clear` to insert a **Free up space** button. Click it to review
the saved tables eligible for removal. **Run all** automatically skips
saving those tables. See [result storage](../../../../docs/notebooks.md#free-up-space)
for the 25 MiB limit and how to keep a full publication snapshot.

Use **Show** to open any artifact individually. The notebook shows only
its result footer. The live preview stays in the viewer.

Click anywhere in a result footer to open the table or artifact in the
side panel. Each table footer shows the row range, column count and run
time when available. Inline tables show five rows, with 100 per page in the panel.
The popover and preview panel offer Arrow downloads and publishing actions.
Open **Publish** to choose a notebook, artifact or dataset. The dialog
saves your working revision, lists included tables and requests confirmation
before sharing. Releases pin source and Arrow results separately.
Use **Other pages** beside the published title to switch between the
notebook and its results. **Copy link** shares the current view. Each link has the same audience.
To give one result a different audience, publish it separately.
See [Share a result](../../../../docs/notebooks.md#share-a-result) for updates,
forks, withdrawal and rollback.

Raw HTML and image URLs stay inert. A Markdown file link opens the local
source. A web link loads in a restricted frame only after a click. Use
**Open in browser** when a site blocks framing or requires scripts.
Paragraphs with links support the same inline formatting as plain prose.
For Markdown the rich editor cannot preserve exactly, click the text or
choose **Edit Markdown** to edit that section in place. Edits autosave.
Choose **Done** or press Escape to return to rendered text. **Edit in Files**
opens the complete notebook source.
The editor checks the graph before accepting a change that would disconnect
a required input.

## Code

Cells and source files use CodeMirror with [VS Code's colors](code-theme.ts),
shortcuts and basic suggestions. The theme follows the system's light or dark
setting. Source files add line numbers, folding and find. In a cell,
Cmd/Ctrl + F searches the page. SQL highlighting uses a short
[DuckDB word list](code-language.ts), so common column names stay plain.

## Input blocks

Type `/input` on an empty line or choose **+ → Input**. Select the
source, give it a unique name and choose **Apply input**.
The block shows `input` and its name above a short description of the source.
Click the header or **Change** to expand the controls below. The summary
keeps showing the current input until you choose **Apply input**. Folding
the controls keeps your pending edits in the open editor. **Cancel** discards them.

- **Published dataset** searches by title and accepts a `/p/…` link from this
  site. Selecting a dataset pins the displayed version. Choose **Follow latest**
  to resolve its current release on each new run. Use **Change** to switch back
  to a pin or upgrade to the current release. Search for **presidential**
  to find the county releases.
- **Private file** lets you select a file from your account or upload CSV or
  JSON. Uploads go straight into your file library and can be used again in
  other notebooks. Deleting a block leaves the file in your library.
- **Allowed domain** records a source such as `api.census.gov`. It grants no
  network access and has no effect on freshness.

Open **…** on a SQL, Python or TSX block and check the table under **Inputs**.
Use that name as a table in SQL or a key in Python's `inputs`. A TSX view reads
one table through `selectedTable()`. Disconnect consumers before deleting a
table input. Older notebooks show their header inputs as blocks after the
opening text. Saving writes those blocks into the Markdown file. Use **Files**
for named outputs and TOML settings.

## Editing a local notebook

With `votermodels open`, [LocalEditor](../preview/LocalEditor.tsx)
and [Workspace](Workspace.tsx) share [EditorWorkspace](EditorWorkspace.tsx),
the document, code cells, save queue, viewer and keyboard shortcuts.
The local editor checks the entire source revision through the paired
CLI and saves only changed files. It can display a TSX draft over existing
local results. Moving or editing prose keeps the open artifact and its
controls in place, including when the text changes on disk. The preview
updates when its TSX or input table changes. **View data** uses the
same rows as the artifact.

The laptop badge shows **Local dev** while editing and **Local** in read-only
previews. It only reports save failures and file conflicts. Use **Run all**
or **Publish** from the top bar and **More** for files, the graph and verification.
When signed in, **Other pages** links to the matching publications for this
account. The preview checks the project’s saved publication IDs and browser
receipts. Read-only sessions can use existing browser receipts.

`--read-only` turns off editing, **Run all**, cell runs, **Verify** and
**Publish**. Running and publishing save pending edits first.
[Local editing](../../../../docs/notebooks.md#preview-and-publish-from-a-local-folder)
covers external edits and conflicts.

## Reading a notebook

The read-only CLI preview and published notebook share the editor’s code cells
and resizable viewer in read-only mode. The first available artifact opens
beside the notebook, or below it on phones. Use **Show** or **Open results**
to choose another artifact or table. **View data** shows the input to an artifact
without discarding its interactive state. Files and the graph use the same
viewer, including **Back to results** and Escape. A local
preview lists the supporting code files sent by the CLI. A published
notebook lists the files included in its release.

Expand a language and block name to read past the first
four lines. The block menu offers **Copy code** and **Hide code**. Expand an
input to inspect its saved sample. Folding code leaves the results and any
interactive artifact mounted. For a standalone release, choose **Full Notebook**
or **Source** under **Other pages** to read the included source. Use **More → Files** for the
notebook Markdown and supporting files or **More → Execution graph** to
inspect dependencies. Readers can choose **Remix** for a private copy. Owners
use **Edit** to return to the working notebook. A linked local notebook
also appears under **Other pages**. Opening a publication never contacts
the CLI. Local links are private to the owner in this browser.
