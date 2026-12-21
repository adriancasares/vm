# @models/ui

React controls and summaries for artifacts. Components use inline styles so the iframe needs no additional stylesheet. React is a peer. Font files load only when the host imports the optional font sheet. [Protocol](../protocol/src/preview.ts)
imports are type-only.

## Typography and color

[Try the type pairings](http://localhost:61000/?story=ui--typography) with `pnpm stories`.
Import `@models/ui/fonts.css` once in each document that needs web fonts.
The sheet uses local Fontsource assets with `font-display: swap` and system
fallbacks. It sets custom properties without styling global elements.
Each family is distributed under the SIL Open Font License in its Fontsource package.

| Role in `typography` | CSS variable | Default |
| --- | --- | --- |
| display | `--models-font-display` | Follows the interface font unless overridden |
| heading, control, label, caption, value | `--models-font-sans` | Manrope, variable 200–800 |
| body | `--models-font-body` | Lato, regular and bold with italics |
| code | `--models-font-mono` | IBM Plex Mono, regular, medium, bold and regular italic |

Use Lato for prose, Manrope for headings, fixed labels and tabular
numbers, and IBM Plex Mono for code. For a Crimson Text headline, set
`--models-font-display: var(--models-font-serif)` on a wrapper.

Use the style objects directly on semantic elements. Set the variables on
a parent to change a whole section, including nested controls. For example,
`.compact { --models-font-sans: var(--models-font-lato); }` switches the interface to Lato.

```tsx
import { colors, typography } from '@models/ui';

export function Summary() {
  return <article style={{ ...typography.body, color: colors.ink }}>
    <h1 style={typography.display}>Road to 270</h1>
    <span style={typography.value}>+2.5 pp</span>
  </article>;
}
```

`colors` exposes ink, muted, line, accent, dem and rep with matching
`--models-*` overrides. The sandbox provides its own document styles.
Artifact TSX can import the JS exports without importing CSS.

## Arrange views with Pane

Give `Pane` a height or put it in a parent with a defined height. Each
`Pane.Item` wraps an independent React view. Use stable, unique IDs.

```tsx
import { Pane } from '@models/ui';

export function Workspace() {
  return (
    <Pane style={{ height: '70vh' }} defaultLayout={{
      direction: 'row', ratio: 0.65, first: 'preview',
      second: { tabs: ['settings', 'notes'] },
    }}>
      <Pane.Item id="preview" title="Preview"><Preview /></Pane.Item>
      <Pane.Item id="settings" title="Settings"><Settings /></Pane.Item>
      <Pane.Item id="notes" title="Notes"><textarea aria-label="Notes" /></Pane.Item>
    </Pane>
  );
}
```

- Omit `defaultLayout` for equal columns. A `PaneLayout` is an item ID, a
  folder with `tabs` and an optional `active` ID, or two layouts split in a
  `row` (left to right) or `column` (top to bottom). The first view gets
  `ratio` of the available space, defaulting to half. Include each ID once.
- Drag a tab to the center of another view to group them, or to an edge
  to split. Drag a divider to resize or double-click to balance it.
  The **Arrange** menu also lets you move a view, change the split direction
  or reset the layout. Arrow keys switch tabs and adjust focused dividers.
- **Picture in picture** floats one view inside the workspace. Drag its
  title to move it or its bottom-right corner to resize. Both accept arrow
  keys. **Dock** returns the view to its slot.
- Hidden tabs stay mounted. Moving a view or resetting the layout preserves
  local state. The layout lives in memory and starts over when the set of
  item IDs changes or the component remounts.

## Declare a parameter

```tsx
import { Select, Slider, Toggle, useParam } from '@models/ui';

export default function Controls() {
  const swing = useParam('swing', 0, { min: -10, max: 10, step: 0.5, label: 'Margin swing' });
  const level = useParam('level', 'state', { options: ['state', 'county'], label: 'Geography' });
  const enabled = useParam('enabled', true, { label: 'Apply swing' });
  return (
    <>
      <Select param={level} />
      <Slider param={swing} disabled={!enabled.value} format={n => n + ' pp'} />
      <Toggle param={enabled} />
      <button onClick={() => swing.setValue(0)}>Reset swing</button>
      <output>{level.value} · {enabled.value ? swing.value : 0} pp</output>
    </>
  );
}
```

- Each hook returns `{ value, setValue, schema }`. Pass the same object to
  multiple controls to keep them in sync. `Segmented` is a radio group that
  shares its string parameter and optional `format` callback with `Select`.
- `Slider` draws a filled track and a circular thumb using `--models-accent`.
  A range input handles touch, dragging, keyboard steps and screen readers.
  The `format` callback supplies both the visible value and its spoken text.
- `Toggle` is a labeled switch. Click anywhere on the label or press Space
  or Enter to change its boolean value. Use `variant="checkbox"` for a check
  mark or `variant="button"` for a pill with a pressed state. All three
  support `disabled` and use the same boolean parameter.
- Numbers require finite min and max, a positive step (defaults to 1) and a
  default on the step grid. Enum options must be distinct strings including
  the default. Invalid declarations or writes throw. Absent or incompatible
  host values fall back to the declared default.
- In a frame the hook registers and subscribes with `globalThis.__models`.
  URL synchronization belongs to the host. Without a host each hook has
  its own state, even when names match. To embed several independent examples
  on one page, wrap each in `ParamHostContext.Provider` with its own
  `register`, `get`, `set` and `subscribe` methods from `ModelsHost`.
  The nearest provider takes precedence over the frame host for `useParam`.
- `className` and `style` apply to the outer element. Custom properties
  `--models-accent`, `--models-dem` and `--models-rep` override control and bar colors.

## Search in Select

With 12 or more options, `Select` opens an editable combobox. Set
`<Select param={level} searchable />` to enable search on shorter lists or
`searchable={false}` to keep prefix navigation. Search matches any part of
the formatted label or underlying value, ignoring case. Arrow keys move
between matches. Enter or a click commits the original option. Escape or
leaving the control restores the selection without writing the search text.

At 100 options, `Select` automatically virtualizes the list. It mounts the
visible rows, a few nearby rows and the highlighted option. The popup fits
above or below the field and scrolls independently. Use `virtualize={false}`
if custom content needs more than 44 px per row. Search works with either
setting. Try [County search](http://localhost:61000/?story=ui--county-search)
with `pnpm stories`.

## Show images in Select

Use `format` for text labels and
`renderOption` for the content of each row and the selected value. The
host still receives the original string. Include the label alongside images
and keep links, buttons and other interactive elements outside the options.

```tsx
<Select param={level} format={value => value === 'state' ? 'States' : 'Counties'}
  renderOption={(value, label) => <>
    <img src={thumbnails[value]} alt="" width={32} height={22} />
    {label}
  </>} />
```

The sandbox allows data and blob image URLs. See the [gallery example](../../apps/web/app/gallery/examples/Select.tsx)
for inline SVG thumbnails. In select-only mode, type a label prefix or use the arrow keys, Home
or End to highlight an option. Enter or Space selects it. Escape or leaving
the control cancels the highlight.

## Read a market input

`useMarket("weight")` subscribes to a named, read-only host input. It returns
`undefined` before the first check or without a matching host binding. Read
`status`, `bid`, `ask`, `midpoint` and `checkedAt` (epoch milliseconds).
Prices range from 0 to 1. Only a live two-sided quote has a midpoint.
Keep a manual override in separate state so new checks never reset it.

## Visual summaries

- `<Legend scale={{ domain: ['Below', 'Above'], colors: ['#975', '#579'] }} />`
  renders one labeled swatch per CSS color. The domain can be numeric and
  `format` can turn values into labels. For a default map fill use
  `<Legend scale={marginLegend()} />` with `marginLegend` from `@models/map`.
- `<ElectoralBar dem={240} rep={230} />` defaults to 538 total.
  `<SeatsBar dem={218} rep={217} total={435} />` requires a total.
  These take whole allocations and show any remainder as unassigned.
  Seat allocation and split-elector calculations belong to the model.
- Place `<Tooltip x={event.x} y={event.y}>...</Tooltip>` beside your map in
  a positioned container. Coordinates are relative to that container.
  Keep essential information available outside hover interactions.

See [working stories](../../apps/components/src/ui.stories.tsx). Run
`pnpm --filter @models/ui typecheck` and `pnpm --filter @models/ui test`
to verify controls, host integration, charts and tooltip placement.
