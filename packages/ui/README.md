# @models/ui

**Design only.** Start with the [ModelsHost and ParamSchema types](../protocol/src/preview.ts).
The first preview supports number, boolean and enum parameters. Use
`apps/components/src/ui*.stories.tsx` to work independently of the editor.

Everything in an artifact that isn't the map: controls, summary charts,
legends, tooltips, layout, and declared params. React only.

## Owns

- **Params**: `useParam(name, default, options)` — the unit of interactivity.
  Declared params sync to the URL, show up in the host's params panel, and can
  be overridden by embeds. Kinds: number (slider), enum (select), boolean,
  election ref, state/unit picker.
- **Controls**: `<Slider>`, `<Select>`, `<Toggle>`, `<Segmented>`,
  `<StatePicker>` — for params rendered inside the artifact itself.
- **Summary charts**: `<ElectoralBar>`, `<SeatsBar>`, `<Histogram>`,
  `<Sparkline>`, `<TimeSeries>`, `<Scatter>`; plain numbers/arrays in.
- **Legend & tooltip**: `<Legend scale={…}>` accepts any `{ domain, colors }`
  (structural — `map`'s scales fit without importing `map`); `<Tooltip>`
  positioned inside the frame.
- **Layout**: `<Layout>`, `<Panel>`, `<Stat>`, headings; theme tokens for light/dark.
- **Storage helper**: `useStoredState` namespaced by artifact id (the sandbox
  origin is shared; storage is not private).

## API sketch

```tsx
const swing = useParam('swing', 0, { min: -10, max: 10, step: 0.5, label: 'Uniform swing' });
const base  = useParam('base', 'president-2024', { options: elections });

<Layout title="2028 swingometer">
  <ElectoralBar dem={ev.dem} rep={ev.rep} total={538} />
  <Legend scale={partisan} format="margin" />
  <Slider param={swing} />
</Layout>
```

## How params reach the host

`ui` doesn't import `runtime`. `protocol` defines a `ModelsHost` interface
(params get/set/subscribe, schema registration and theme); `runtime`
installs an implementation on `globalThis.__models`. `useParam` uses it when
present and falls back to in-memory state otherwise (stories, tests, plain
React apps).

## Depends on

`@models/protocol` (types only). React (peer). Radix primitives for
accessible controls. Not `map`, not `data`.

## Not in scope

Geometry, data loading, the host's params panel (that's `apps/web`, drawn from
the schema this package registers).

## Port from `6e6b7bc`

`packages/web/src/charts/*` (ElectoralBar, SenateBar), `ui/Controls.tsx`,
`ui/format.ts`, the slider bits of `MapOptions.tsx`, and the URL codec idea in
`state-codec.ts`.

## Work on it independently

`apps/components` stories; no host installed, so params use local state.
A fake `ModelsHost` in tests checks schema registration and URL sync.

## Open questions

- Styling approach (CSS modules vs Tailwind vs vanilla-extract) — must work
  inside artifacts without a build step on the user's side.
- How much of params' URL encoding lives here vs `runtime`.
