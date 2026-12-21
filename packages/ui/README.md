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
| display | `--models-font-display` | Follows the body font unless overridden |
| control, label, caption, value | `--models-font-sans` | Manrope, variable 200–800 |
| heading, body | `--models-font-body` | Lato, regular and bold with italics |
| code | `--models-font-mono` | IBM Plex Mono, regular, medium, bold and regular italic |

Use Lato for headings and prose, Manrope for controls, fixed labels and
tabular numbers, and IBM Plex Mono for code. For a Crimson Text headline, set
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

A single view fills its pane. Drag the small grip at the top to move it.
Hover or focus the grip to reveal the layout controls. On touchscreens
these controls are always visible. A tab strip appears when views share a
side or split pane. Drag along the strip to reorder tabs, or drag away
from it to move a view. Escape cancels a move.

### Keep one view primary

Set `primary` to the ID of the view that stays visible. Other items move
independently. You can use the left, right, bottom and picture-in-picture
positions at the same time, without nesting splits. [Try the map workspace](http://localhost:61000/?story=ui--pane)
with `pnpm stories`.

```tsx
<Pane primary="map" positions={['right', 'left', 'bottom', 'pip']} style={{ height: '70vh' }}>
  <Pane.Item id="map" title="Map"><Map /></Pane.Item>
  <Pane.Item id="settings" title="Settings" defaultPosition="left"><Settings /></Pane.Item>
  <Pane.Item id="results" title="Results"><Results /></Pane.Item>
  <Pane.Item id="notes" title="Notes"><textarea aria-label="Notes" /></Pane.Item>
</Pane>
```

- Drag a grip or an individual tab to the left, right or bottom edge.
  Drop over the primary view to float it at the pointer. A preview shows
  where it will land. The **⋯** menu moves the active view without dragging.
- Each side has its own tabs and divider. Dropping onto a side adds a tab.
  Use the button beside the tabs to switch between horizontal and vertical tabs.
- Bottom and picture-in-picture each show one view. Dropping into an
  occupied position swaps the two views. If several views start in one
  of these positions, a picker selects which one to show and move.
- Drag the floating grip to reposition the view or take it to an edge
  to dock it. Resize from its corner. Arrow keys adjust the focused
  floating grip, resize handle or divider.

`positions` lists the permitted destinations. Omitting it enables all four,
starting on the right. Each secondary item starts at its `defaultPosition`
or the first permitted position. Changing those settings restores the starting
placements. Moving panes keeps their contents mounted, including unsaved edits.

### Allow rearrangeable splits

Omit `primary` to let users rearrange all views. In this mode, configure
`limits` and `defaultLayout` instead of `positions`.

```tsx
import { Pane } from '@models/ui';

export function Workspace() {
  return (
    <Pane style={{ height: '70vh' }}
      limits={{
        maxPanes: 2,
        splits: ['vertical'],
        tabs: ['vertical', 'horizontal'],
        pictureInPicture: true,
      }}
      defaultLayout={{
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

The author sets `limits`. The **Arrange** menu and drag previews only offer
moves within them. [Try the split layout](http://localhost:61000/?story=ui--split-panes)
with `pnpm stories`.

| `PaneLimits` option | Default | Effect |
| --- | --- | --- |
| `maxPanes` | `2` | Maximum docked regions. A tab group counts as one. Floating a view reserves its docking slot. |
| `maxDepth` | `2` | Maximum splits along any path. Use `1` for a single divider or `0` for tabs only. |
| `splits` | `['vertical', 'horizontal']` | A vertical divider puts views side by side. A horizontal divider stacks them. Use `[]` to disable splits. |
| `tabs` | `['vertical', 'horizontal']` | Vertical tabs appear down the left, horizontal tabs across the top. Offer both to let users switch or `[]` to disable grouping. |
| `pictureInPicture` | `true` | Allow one floating view inside the workspace. |

The first allowed orientation is the starting one. Without `defaultLayout`,
Pane splits evenly up to the limits and groups extra views as tabs in the
last pane. If grouping is disabled, provide enough slots for all views.

A `PaneLayout` is an item ID, a folder with `tabs` and an optional `active`
ID, or two layouts split in a `row` (left to right) or `column` (top to
bottom). The first view gets `ratio` of the space, defaulting to half.
Explicit layouts must respect the limits and include each ID once. For
example, a main view with two stacked companions needs `maxPanes: 3`
and both divider orientations.

- Drag a grip or tab to the center of another view to group them, or to an edge
  to split. If the split is unavailable, a compatible group can still accept
  the view as a tab. Drag a divider to resize or double-click to balance it.
  The **Arrange** menu also lets you move a view, change the split direction
  or reset the layout. Arrow keys switch tabs and adjust focused dividers.
- **Picture in picture** floats one view inside the workspace. Drag its
  grip to move it or its bottom-right corner to resize. Both accept arrow
  keys. **Dock** returns the view to its slot.
- Hidden tabs stay mounted. Moving a view or resetting the layout preserves
  local state. Changing the limits restores the initial layout and keeps
  the views mounted. Changing the set of item IDs remounts the workspace.
  Layout changes live in memory.

## Declare a parameter

The editor, viewer and component gallery automatically show a `Slider`
for each number, a `Toggle` for each boolean and a `Select` for each list
of options. Use the returned parameter directly in your model. You can
also add controls inside the model to edit the same value, as below.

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

## Compare margins

`MarginChart` draws negative values left of zero and positive values right.
Give each row a stable ID and pass the rows in display order. The axis uses
the largest absolute margin in the full list, so scrolling keeps the same
scale. Use `minExtent` to keep the axis at least that wide when filtering.

```tsx
import { MarginChart } from '@models/ui';

const rows = [
  { id: 'a', label: 'North', margin: -3.5 },
  { id: 'b', label: 'South', margin: 2 },
  { id: 'c', label: 'West', margin: null },
];

export function Change() {
  return <MarginChart label="Region" rows={rows} minExtent={5}
    format={n => (n > 0 ? '+' : '') + n + ' pp'} />;
}
```

- `format` supplies the row values and axis labels. Zero gets its own label.
  Null and non-finite margins show **No data** and draw no bar.
- `topN={10}` keeps the first ten rows after your sort and filters. Omit
  it to show all rows. The scale still includes the full input by default.
- Set `fitScale` to fit both sides of the axis to the largest absolute
  margin in those rows, ignoring `minExtent`. The scale stays fixed as
  you scroll. Try **Closest first**, **Top N** of 10 and **Adjust to scale**
  in the House example.
- `visibleRows` defaults to 10. Longer lists scroll under a fixed header
  and mount only the visible rows and a small buffer. Set `virtualize={false}`
  to mount every row, for example to make all names searchable in the page.
- [House margins](http://localhost:61000/?story=ui--house-margins) uses
  simulated Republican minus Democratic percentage points. Negate a
  D-minus-R margin from the map to put blue on the left and red on the right.
  Override `--models-dem` and `--models-rep` to recolor the two sides.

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
