# @models/notebook

Portable notebook documents with TOML front matter and Markdown content.
[County swing clusters](../../examples/notebooks/county-clusters/clusters.notebook.md)
shows a notebook with three public datasets and external source files.

- `discoverNotebooks(paths)` lists every `*.notebook.md` entry in a repository
  tree. Resolve external files relative to their entry with `resolveFile(entry,
  src)`. Shared files may use `../` within the repository. The caller must also
  prevent symlinks escaping a local checkout.
- `parseNotebook(source)` reads top-level SQL, Python, TSX and artifact fences
  with a quoted `id`. Plain code examples remain prose. Set `src` for relative
  files, `use` for published artifacts, or put code in the fence. Metadata
  fields can also go under `[blocks.<id>]` in front matter. Duplicate settings,
  unknown properties and unresolved block references throw.
- `serializeNotebook(doc)` emits canonical source. Comments and spacing in
  TOML can change and line endings become LF. The editor separates adjacent
  prose blocks with a reserved `<!-- models:block -->` comment.
- `executionOrder(doc)` validates IDs, names, output references and cycles.
  It returns executable blocks in dependency order, including visualizations,
  leaving display order unchanged. SQL and Python default to manual execution.
  TSX and artifact blocks default to automatic previews.

An input list uses each reference's last segment as the local name. Use a
binding table to rename inputs. A block with no named outputs is addressed
by its ID. Reference individual named outputs with `block.output`.

````markdown
+++
title = "Comparison"
[blocks.chart.inputs]
rows = "analysis.totals"
+++

```input id="votes" ref="models/president-2024-county@medsl-v20"
```

```artifact id="chart" use="aBcDeFgH1234@0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
```

```python id="analysis" inputs=["votes"] outputs=["totals"] src="./totals.py"
```
````

The example artifact reference is illustrative. In the web app use the
12-character artifact ID and the 64-character hash of its current public
revision. A private or superseded revision cannot load. See the
[notebook guide](../../docs/notebooks.md) for the editor and worker.

Run `pnpm --filter @models/notebook typecheck` and `pnpm --filter @models/notebook test`.

## Input blocks and stable IDs

Input fences place a table or domain declaration in reading order. A table's
`ref` is available at `doc.inputs[id]`. Each reference needs a matching input
block. The parser converts legacy `[inputs]` declarations to blocks after any
opening prose. Serialization and the first save write them as fences. This
one-time conversion uses canonical formatting and can remove TOML comments.
A domain is provenance only. It grants
no network access and cannot be a computation dependency.

````markdown
```input id="votes" ref="datasets/abCDEF123456@2" uid="v1"
```

```input id="notes" ref="files/abc123xyzABC@1"
```

```input id="census" domain="api.census.gov"
```
````

Use `@latest` instead of a dataset version to follow new releases on future
runs. An input with no reference or domain is an unconfigured placeholder.

`ensureBlockIds(source, previous?)` adds missing `uid` values to valid source
fences when saving. Keep the uid when renaming a block and use a fresh uid
when duplicating one. Only the readable `id` is used in dependency expressions.

## Clear intermediates

A `clear` fence sets a storage boundary in reading order. It has an ID and
optional UID, contains no code and cannot be a dependency. For example,
after a SQL block reads a table and before a view shows the SQL result, insert

````markdown
```clear id="clear"
```
````

The host may omit the earlier table snapshot when no later cell or view
uses it. The worker still computes dependencies in graph order.
