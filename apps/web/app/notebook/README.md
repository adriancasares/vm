# Notebook editing

The Document view edits a [portable Markdown notebook](../../../../packages/notebook/README.md).
Open **Notebook options** (… beside the title) and switch to **Graph**
for dependency order or **Files** for the entry and its supporting sources,
even if a draft has syntax errors. Duplicating a file-backed block
keeps the same file reference.

The same menu contains editing commands, datasets, revision information,
run history, worker setup, agent access and imports. If no worker is selected,
**Run all** or a cell’s **Run** opens the connection controls. Use **Save**
after editing to create a revision.

## Document

Select prose to format it with the Bubble toolbar. Type `/` on an empty
line to insert a block. Hover over a block to reveal its grip, then drag to
move it or click for actions. Alt/Option + Shift + ↑ or ↓ moves a text
block from the keyboard. Backspace at the start of a heading keeps its
words as a paragraph. The [playground](../../../notebook-playground/README.md)
shares these controls and lets you compare toolbar modes.

SQL, Python and TSX use inline CodeMirror editors. Hover over or focus a
block to reveal its margin controls. Choose **…** for the filename, inputs,
copy and code visibility. Artifact source starts collapsed. Long lines
scroll within the cell. Use **Run** or Cmd/Ctrl + Enter to run SQL or
Python with a connected worker. The host renders
artifacts inside its sandbox and keeps run outputs separate from the source.

Document preserves raw HTML and Markdown it cannot round-trip as inert
blocks. Use **Edit in Files** for those blocks. The editor checks the graph
before accepting a change that would disconnect a required input.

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
