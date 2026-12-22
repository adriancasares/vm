# Notebook editor playground

From the repository root, run `pnpm install --frozen-lockfile` and
`pnpm --filter @models/notebook-playground dev`. Open
[localhost:2720](http://localhost:2720/). This standalone Tiptap editor keeps
one draft in browser storage. Use the top-right menu to start blank or
restore the example.

Choose **Toolbar** in the header to switch without resetting the document or
undo history. The browser remembers the choice. Each mode also has a link.

| Mode | Try it |
| --- | --- |
| [Bubble](http://localhost:2720/?toolbar=bubble) | Select a few words to reveal formatting. This is the default. |
| [Floating](http://localhost:2720/?toolbar=floating) | Click in a paragraph and move the cursor. |
| [Sticky](http://localhost:2720/?toolbar=sticky) | Scroll until the toolbar reaches the header. It stays there. |
| [Fixed](http://localhost:2720/?toolbar=fixed) | Find the toolbar directly below the header at any scroll position. |
| [Inline](http://localhost:2720/?toolbar=inline) | Scroll past the toolbar with the rest of the page. |

Press Escape to dismiss a bubble or floating toolbar. Undo, redo and insert
remain available in the header in these two modes.

- Click below the last line or between two code cells to write. Select text to
  format it or type `/` on an empty line
  to search for a block. Hover over a block, tap it on a touch screen or
  tab to the gutter to reveal its controls. The **+** inserts below a block.
- Drag a six-dot grip to the green line. Press Escape to cancel or use
  Undo after dropping. Click the grip for actions. With the cursor inside
  a block, press Alt/Option + Shift + ↑ or ↓ to move it.
- Press Backspace at the start of a heading to keep its words as a paragraph.
  Erasing all its text or choosing **Delete heading** leaves a blank paragraph
  in place. Undo restores the heading.
- Open **bike_share** to inspect the fictional rows. Edit a SQL block and
  press Cmd/Ctrl + Enter. Try adding `WHERE rider = 'Member'` before
  `GROUP BY` in the first query. Toggle Chart and Table to compare results.

Each SQL run uses its own SQLite database in a browser worker, with one
statement, a 500-row limit and a five-second timeout. The two example queries
run automatically. Python and TSX support editing and export only.

Open **Source** to read or copy the current notebook Markdown. The file
picker also shows the playground implementation, including `toolbar.ts`,
`blocks.ts` and `output.ts`. The example chart is a local SVG view of the
SQL results. The web host uses a separate sandbox for artifact previews.

**Export** downloads a [Markdown notebook](../../packages/notebook/README.md)
with inline code. The file excludes results and the playground's sample
table. Queries against `bike_share` need an equivalent input elsewhere.
The playground has no connection to private notebooks, revisions or workers
on the [web host](../web/README.md).

Run `pnpm --filter @models/notebook-playground typecheck` and
`pnpm --filter @models/notebook-playground playground:test`. The latter
builds the app and runs Playwright against a preview on port 2721. Install
Chromium with `pnpm --filter @models/notebook-playground exec playwright install chromium`
if needed.
