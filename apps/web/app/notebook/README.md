# Notebook editing

The Document view edits a [portable Markdown notebook](../../../../packages/notebook/README.md).
Use Graph to check dependency order. Files shows the entry and its supporting
sources, even if a draft has syntax errors. Duplicating a file-backed block
keeps the same file reference.

1. Expand **Datasets** or **Attach a dataset** above the blocks. Choose a
   presidential year or **Public upload**. For an upload, paste its 12-character
   file ID or a reference such as `files/abc123xyzABC@1`.
2. Choose a unique alias or accept the suggested name. For presidential
   results, choose **Pinned · MEDSL v20** or **Follow latest**. Change that
   choice next to the alias any time.
3. Choose **Attach** to record the reference in front matter. This action
   neither runs the notebook nor downloads data.
4. Expand **Inputs** on a SQL or Python block and check the alias to make
   it a dependency. Use that name as a table in SQL or as a key in Python's
   `inputs`. Disconnect a dataset from all blocks before removing it.

Use Files to rename inputs, bind individual named outputs and edit advanced
TOML settings. The editor renders prose as React elements and leaves raw HTML
and remote resources inert. Artifact preview and run controls belong to the host.
