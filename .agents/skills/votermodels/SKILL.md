---
name: votermodels
description: Create, edit, run, debug, and publish Voter Models notebooks for politics, elections, and economics. Use when working with *.notebook.md files, the votermodels CLI, published datasets, or interactive React maps and charts built with @models/data, @models/map, and @models/ui.
---

# How to use

Start with a local `*.notebook.md` file. A [Voter Models](https://votermodels.com) notebook combines Markdown, data imports, SQL or Python transformations, and interactive React visualizations called artifacts.

Install the CLI with `brew install votermodels/tap/votermodels`. SQL and Python also need `uv` (`brew install uv`).

- `votermodels run study.notebook.md` computes the tables locally.
- `votermodels open study.notebook.md` opens the browser editor. It also accepts a folder. Keep the command running while the user edits, runs, or publishes. Saves go back to disk over a local connection. Keep pairing links and codes private.
- Use `votermodels open study.notebook.md --read-only` to inspect unfamiliar notebooks first. Notebook code runs with the user's file and network access.

# Notebook format

The following example illustrates the notebook format. The CLI examples use `study.notebook.md` as a placeholder for your notebook’s filename. The optional TOML header goes first, between `+++` lines. Give each executable block a unique, quoted `id` on a top-level fence. A plain language fence without attributes displays sample code.

````markdown
+++
title = "Close presidential races in 2024"
+++

How many reporting units had a margin below the selected threshold?

```input id="votes" ref="datasets/USPres2024Co@1"
```

```sql id="margins" inputs=["votes"]
SELECT abs(margin) * 100 AS gap FROM votes WHERE margin IS NOT NULL
```

```tsx id="headline" inputs=["margins"]
import { selectedTable } from "@models/data";
import { Slider, useParam } from "@models/ui";

const table = await selectedTable();

export default function Headline() {
  const limit = useParam("limit", 1, {
    label: "Margin (percentage points)", min: 0, max: 10, step: 0.5
  });
  if (!table) return <p>Run the margins query.</p>;
  const count = table.rows.filter(row => Number(row.gap) < limit.value).length;
  return <>
    <Slider param={limit} />
    <p>{count} reporting units below the threshold</p>
  </>;
}
```
````

Markdown sets reading order. `inputs` sets execution order. You can move `headline` above the query and it will still read `margins` after `votes` loads. Declare every dependency and avoid cycles. Blocks share tables. Variables stay local to each block.

# Datasets

Use an empty `input` fence. Find published tables in the [dataset catalog](https://votermodels.com/datasets.md) and copy the versioned `ref`. In the browser editor, search by title or paste a published dataset link. Pin the version so a new release won't silently change the analysis.

For a CSV, JSON, Parquet, or Arrow file beside the notebook, use a local reference such as `ref="local/votes.csv"`. CSV columns load as strings, so cast numeric fields before doing arithmetic. To supply a private file for one run, use `votermodels run study.notebook.md --input votes=path.arrow`.

- **SQL** reads each input as a DuckDB table and returns one query result. Downstream blocks reference it by block ID.
- **Python** reads `inputs["votes"]` as a PyArrow table. Call `output(result)` once with a table, pandas DataFrame, list of row dictionaries, or dictionary of columns. Printing a value doesn't produce a table.
- **Multiple Python outputs** require `outputs=["counties","states"]` on the fence. Call `output(counties, "counties")` and `output(states, "states")` exactly once each. If the block ID is `analysis`, use `inputs=["analysis.states"]` downstream and read `states` in SQL or `inputs["states"]` in Python.

# Artifacts

Default-export a React component from a `tsx` block. It can take zero or one table. Join multiple tables upstream and handle `null` from `await selectedTable()` when results are unavailable. Use static imports from `react` and named imports from `@models/data`, `@models/map`, or `@models/ui`.

Use `useParam` for interactive settings. Give each setting a stable name, pass the parameter to a control, and read its `.value` when rendering. In the example, moving the slider recounts rows without rerunning SQL.

# Component library

Browse the [component gallery](https://votermodels.com/docs/component-gallery.md) and open the relevant example for exact props and working TSX, such as [Map](https://votermodels.com/docs/component-gallery.md?component=Map).

| Goal | Components to start with |
| --- | --- |
| Shade regions and add context | `Map`, `Fill`, `Borders`, `Labels` from `@models/map` |
| Let readers change assumptions | `Slider`, `Toggle`, `Segmented`, `Select` from `@models/ui` |
| Show results and explain colors | `MarginChart`, `SeatsBar`, `ElectoralBar`, `Legend`, `Tooltip` from `@models/ui` |

For maps, key values by geography ID. Preserve leading zeros and check that the data and boundaries use the same geography and year.

# Development and debugging

- Run `votermodels run study.notebook.md --target margins --json` to isolate the query and its dependencies. Add `--force` to bypass cached results.
- Run the notebook, then check rendering and interactions in `votermodels open`. A successful run alone doesn't exercise the React component.
- For an experimental mobile preview, use `votermodels screenshot study.notebook.md --target headline --size 390x844 --param limit=2`.
- For linked TSX files, run `npm install -D @votermodels/types` and add `@votermodels/types` to `compilerOptions.types`. Use TypeScript 5.9+ with bundler resolution and `npx tsc --noEmit`.
- See `votermodels <command> --help` for CLI options.

# Publishing

Run `votermodels publish study.notebook.md --dry-run` to inspect what would be included. Remove `--dry-run` or choose **Publish** in the preview to open the web portal. Keep the CLI running while the user signs in, creates or updates a page, chooses an audience (private, unlisted, or public), reviews the contents, and confirms the upload. Share the link the CLI prints. The published snapshot stays available after the CLI stops.

Recommend **Allow visitors to view the full notebook** when the code and data can be shared. Readers can inspect inputs, follow calculations, and adapt the source. Use `--target headline --mode full` to open directly on the artifact while keeping the notebook available. To publish an intermediate table as its own dataset, target its block instead, e.g. `--target margins`.

For restricted inputs, create a shareable table upstream and choose **Results only**. **Readers can download the entire table behind an artifact, including hidden columns.** Remove sensitive rows and columns before passing the table to TSX. The artifact source is also shared.

# Reusing published notebooks

Paste a published notebook link into the input picker to choose a table, or copy the reference from its table page. For `/m/counties-Abcdef123456` the case-sensitive 12-character publication ID is `Abcdef123456`. Pages in the same publication share that ID. A separately published dataset gets its own ID. `@3` pins version 3 of the whole publication. Use the exact table name when there is no default.

| Table | Input `ref` |
| --- | --- |
| Default, if available | `datasets/Abcdef123456@3` |
| Named table | `datasets/Abcdef123456@3/counties` |
| Another table from the same version | `datasets/Abcdef123456@3/states` |
| Named Python output | `datasets/Abcdef123456@3/analysis.states` |

Named imports are available in the source build. With Homebrew CLI 0.0.4 or earlier, download named tables as Arrow files and use local inputs.

To adapt a shared full notebook, choose **More → Download notebook and data** or append `.git` to the public page path and run `git clone` on that URL. The clone is a read-only snapshot. Review its code before running it locally.

# Best practices

- For longer blocks, put `src="./headline.tsx"` on the opening fence and leave the body empty. Paths are relative to the notebook. This also works for `.py` and `.sql` files. When renaming a block, update consumers and preserve its `uid` if present.
- Match the layout to the user's question. A headline above a chart can highlight one comparison. A map beside a panel of controls can help readers explore scenarios.
- For a notebook the user plans to maintain, suggest a GitHub repository for the notebook and linked files. Keep `.models/` and private inputs out of Git.

# Additional documentation

- [Notebook guide](https://votermodels.com/docs/notebooks.md) covers file formats, caching, and sharing modes.
- [Data availability](https://votermodels.com/docs/data-availability.md) describes coverage and gaps.
- [Model design](https://votermodels.com/docs/model-design.md) offers ideas for structuring an interactive model.
