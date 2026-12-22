# Notebook editing

The [portable Markdown notebook](../../../../packages/notebook/README.md) is
the main page. Choose **Files** in its header to open the entry or supporting
source in the side viewer, even if the draft has syntax errors. Edits appear
in the notebook as you type. Closing the viewer keeps edits in the draft.

Edit the title directly above the document. Click the title in the top bar
to jump back to it, then press Enter to return to the body. Renaming a
notebook leaves its Markdown intact. Each notebook has a state avatar in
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
the last available result in execution order. Runs from other tabs and earlier
visits can update inline tables without opening the viewer.
Files, the **Execution graph**, results, artifacts and web links share the
full-height viewer on the right. Tables start at 33% of the window width
and artifacts at 60%. On phones, the viewer appears below the notebook.
Drag the left edge or focus it and use the arrow keys to resize the panels.
Opening another item can widen the viewer but never shrinks it. Double-click
the edge to reset the split for the current item. Switch between **Results**
and **Data** when a preview has a table input. At exactly 60% viewer width,
Escape steps down to 33%. At 33% or a custom width it closes the viewer.
On phones, Escape closes the stacked viewer directly.

The viewer shows one item at a time. While it is open, focusing a different
block shows its results once available. A file or result highlights the corresponding
block. Open a file, graph or link over a result and use **Back to results**
to return. Closing the viewer keeps your edits.

Drag the view name onto the notebook to put it beside a pinned **Notebook**
tab. Drag it back to the viewer or, if the viewer is closed, to the highlighted
edge. Press Escape during a drag to cancel. The notebook tab bar disappears
when the last extra tab moves away or closes.

**Notebook options** (… in the header) contains editing commands, datasets,
revision information, run history, worker setup, agent access and imports.
If no worker is selected, **Run all** or a cell’s **Run** opens the connection controls.

## Document

Start typing in a new notebook or click below the last line or between
cells to write. Select prose to format it with the Bubble toolbar. Type `/` on an empty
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

Click **Run** beneath SQL or Python. After a run, hover over the code or
focus it to run again. Click **Show** beneath an artifact to open it in
the viewer. If its input is missing, this runs the required steps first.
Cmd/Ctrl + Enter runs an inline query or script or shows an inline TSX block.

Click **…** or the drag grip to open the block popover. It shows the
language and inputs. Open a linked file, copy the complete source, hide
or show code, or use the bottom row to duplicate, move or delete the block.
Duplicating a file-backed block keeps the same file reference.

While a run is active, the header shows its phase and elapsed time and offers
**Cancel**. Each cell shows **Running**, **Stale** or **Failed** beside its
controls. These don't move the page, and the previous result stays until its
replacement loads. An error appears in the cell that raised it until a later
run settles. Errors from before the first step appear above the notebook.

Use **Reset notebook results** beside **Run all** to clear displayed tables,
previews and run errors. The browser remembers the reset for this notebook.
Source files, prose, undo history and downloads in **Run history** stay intact.
New runs show their results as usual.

The first preview needs an explicit **Show** each time you open the notebook
or reset results. After that, a new run can refresh the artifact in the
viewer. The notebook shows only its result footer. The live preview stays
in the viewer.

Click anywhere in a result footer to open the table or artifact in the
side panel. Each table footer shows the row range, column count and run
time when available. Inline tables show five rows, with 100 per page in the panel.
The popover and the preview panel both offer Arrow downloads and private
copies of datasets or artifacts.

Raw HTML and image URLs stay inert. A Markdown file link opens the local
source. A web link loads in a restricted frame only after a click. Use
**Open in browser** when a site blocks framing or requires scripts.
Choose **Edit in Files** for Markdown the editor cannot round-trip.
The editor checks the graph before accepting a change that would disconnect
a required input.

## Code

Cells and source tabs use CodeMirror with [VS Code's colors](code-theme.ts),
shortcuts and basic suggestions. The theme follows the system's light or dark
setting. Source tabs add line numbers, folding and find. In a cell,
Cmd/Ctrl + F searches the page. SQL highlighting uses a short
[DuckDB word list](code-language.ts), so common column names stay plain.

## Datasets

1. In **Notebook options**, expand **Datasets** or **Attach a dataset**. Choose a
   presidential year or **Public upload**. For an upload, paste its 12-character
   file ID or a reference such as `files/abc123xyzABC@1`.
2. Choose a unique alias or accept the suggested name. For presidential
   results, choose **Pinned · MEDSL v20** or **Follow latest**. Change that
   choice next to the alias any time.
3. Choose **Attach** to record the reference in front matter. This action
   neither runs the notebook nor downloads data.
4. Open **…** on a SQL or Python block and check the alias under **Inputs** to make
   it a dependency. Use that name as a table in SQL or as a key in Python's
   `inputs`. Disconnect a dataset from all blocks before removing it.

Use Files to rename inputs, bind individual named outputs and edit advanced
TOML settings.
