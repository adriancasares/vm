# Notebook editor playground

From the repository root, run `pnpm install --frozen-lockfile` and
`pnpm --filter @models/notebook-playground dev`. Open
[localhost:2720](http://localhost:2720/). This standalone Tiptap editor keeps
one draft in browser storage. Use the top-right menu to start blank or
restore the example.

- Edit text in place. Select text to format it or type `/` on an empty line
  to search for a block. Hover over a block, tap it on a touch screen or
  tab to the gutter to reveal its controls. The **+** inserts below a block.
- Drag a six-dot grip to the green line. Press Escape to cancel or use
  Undo after dropping. Click the grip for actions. With the cursor inside
  a block, press Alt/Option + Shift + ↑ or ↓ to move it.
- Open **bike_share** to inspect the fictional rows. Edit a SQL block and
  press Cmd/Ctrl + Enter. Try adding `WHERE rider = 'Member'` before
  `GROUP BY` in the first query. Toggle Chart and Table to compare results.

Each SQL run uses its own SQLite database in a browser worker, with one
statement, a 500-row limit and a five-second timeout. The two example queries
run automatically. Python and TSX support editing and export only.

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
