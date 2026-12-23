# @models/notebook-editor

Browser controls shared by the [notebook playground](../../apps/notebook-playground)
and the [web host](../../apps/web/app/notebook). Mount `controls` with a Tiptap
editor, its root shell and a menu created with `createMenu`. Destroy the editor
and abort the menu listeners when the shell unmounts. Bubble is the default.
The playground provides its own toolbar switcher.

The host owns notebook files, executable block identity and outputs. Pass
`createCell` and `copy` to supply those nodes. A move keeps the same node.
The controls never load datasets, submit runs or execute code.

For a custom cell popover, mark its trigger with `data-block-menu` and
include the items from `controls(...).actions(index)` for that top-level
block. Refresh the items after a document change. Clicking the grip opens
that trigger. Dragging and keyboard reordering still work. Blocks without
a trigger use the shared menu.

Run `pnpm --filter @models/notebook-editor typecheck` and
`pnpm --filter @models/notebook-playground playground:test`.

Pass `createInput` to add **Input** to the insertion menu and enable
`/input`. Its JSON node belongs to the host just like a code cell.
Pass `createClear` to add **Clear intermediates** and enable `/clear`.
