# @models/ui

React controls and summaries for artifacts. Components use native elements
and inline styles so the iframe needs no additional stylesheet. The only
runtime dependency is the React peer. [Protocol](../protocol/src/preview.ts)
imports are type-only.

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
  accepts the same props as `Select`. Both take an optional option formatter.
- Numbers require finite min and max, a positive step (defaults to 1) and a
  default on the step grid. Enum options must be distinct strings including
  the default. Invalid declarations or writes throw. Absent or incompatible
  host values fall back to the declared default.
- In a frame the hook registers and subscribes with `globalThis.__models`.
  URL synchronization belongs to the host. Without a host each hook has
  its own state, even when names match.
- `className` and `style` apply to the outer element. Custom properties
  `--models-accent`, `--models-dem` and `--models-rep` override control and bar colors.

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
