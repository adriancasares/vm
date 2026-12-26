# Model design guide

Use this starting point when building with an agent or by hand. A reader
should be able to see the answer, change an assumption and explain why the
answer moved. Start with one question and one comparison.

## Choose the working document

- For a calculation with several inputs, use a [notebook](notebooks.md).
  Pin the inputs, join in SQL, use Python where needed and pass one compact
  table to the TSX view. In the hosted frame, read it with
  `selectedTable()` from `@models/data`. Handle an absent table and a failed read.
- For a simple interactive view, start with one TSX module that exports a
  default React component. Use the [agent editing guide](/docs/agents.md)
  and [gallery](/docs/component-gallery.md). Use the Models draft as the
  deliverable. If a connection lacks notebook access, say what needs to be
  connected and preserve the calculation. Never fill missing data with
  plausible numbers.
- Use the platform map for geographic questions. Use a ranked list for
  contributions and a time series for change over time. A plain accessible
  table works when the exact values matter most. Check the actual
  [UI](../packages/ui/src/index.ts) and [map](../packages/map/src/index.ts)
  exports before naming a component.

## Compose the first screen

1. **Answer.** Write a headline that names the measure, place and period.
   Show the current value, units and baseline together. Explain the sign.
   Keep the conclusion accurate when controls change.
2. **Decision.** Put the choice that changes the interpretation first.
   Use `useParam` with a stable name, sensible default, label and valid
   range or options. The host supplies controls. Keep transient hover local.
   Make the baseline easy to restore.
3. **Evidence.** Give one chart or map most of the space. Keep its legend
   and scope beside it. On wide screens put the supporting comparison
   alongside. On a phone stack the answer, main view and detail in that
   order. Keep important values available by keyboard and touch.
4. **Method.** Show matched and expected counts, source version, dates,
   exclusions and the most consequential assumption. Separate reported
   values, estimates, projections and market prices. Label simulated data.

## Typography and color

Use Lato Bold for model titles and section headings, as in notebooks and
Docs. In a model frame, a plain `h1` or `h2` already uses Lato Bold. Use
Lato Regular for explanations and Figtree for controls, labels and numbers.
The [typography example](/docs/component-gallery?component=Typography)
lets you try those choices with a sample headline and value.

Use [`@models/ui`](../packages/ui/src/theme.ts) styles such as `typography.body`
for prose, `typography.value` for tabular figures and `typography.caption`
for context. Start with 16 px outer padding, 8 px between related items
and 24 px between sections.

Use `colors.ink` for text, `colors.muted` for context and `colors.line` for
dividers. Pair `colors.highlight` with dark text for a selected control.
Use `colors.accent` for links on a light background. Reserve party colors for party meaning.
Repeat color distinctions with labels or patterns. Keep units, precision
and scale consistent across views.

## A worked design brief

**Which way did Texas counties swing from 2016 to 2020?** Use the
[reference notebook](../examples/notebooks/texas-swing/weights.notebook.md).
Bind its `counties` output. Above the map show **R 3.22 pp** for equal
counties alongside **D 2.86 pp** weighted by 2016 votes. Explain that
positive values mean movement toward Democrats.

Offer **Equal counties**, **2016 votes** and **2020 votes**. Changing the
choice should update the highlighted average and a ranked list of county
contributions. Keep the county swing colors fixed because the county
measure never changed. Label the list with its comparison against equal
weight. Show that all 254 counties matched. Avoid calling any of these
means the statewide election margin.

## Check before handing over

- Recompute the headline independently. Inspect the largest contributor.
  Try a different denominator, period or weighting. Report whether the
  conclusion survives. A county association cannot establish individual behavior.
- Join on string IDs and compatible boundaries. Reject accidental duplicates.
  Pass [keyed values](../packages/map/src/values.ts) to `Fill`. Shuffle the
  input, remove a row and set another to zero. Show missing values separately
  and keep a common zero-centered scale for signed comparisons.
- Compile, then inspect the actual sandbox at 390 and 1280 px. Try keyboard
  navigation, long labels, empty data, every control extreme and reset.
  Check that controls update both the numbers and the explanation without
  refetching fixed inputs. Report which checks you could run.
- Return the draft or review link, the finding, its strongest limitation
  and one useful next test. Leave publication to the owner. Review every
  included table before sharing. A full notebook can include private inputs.
