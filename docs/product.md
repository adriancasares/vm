# Product

## Pitch

Clean, joined, ready-to-run election data, plus building blocks to map it;
you (or your agent) write only the interesting part. The advantage is the data
work — mapping past elections onto current counties, CT planning regions, AK
house districts, fusion votes — not the map, which is easy to copy.

## Who it's for

1. **Election analysts on Twitter/Bluesky/Substack.** Already make swingometers
   and what-if maps in Excel, QGIS, Datawrapper. Want speed and a link.
2. **Data journalists.** Need embeds that hold up on a news site and clear sourcing.
3. **Campaign and party staff.** Would pay; need private models and their own
   data (voter-file aggregates, internal polls).

## Shape

- An artifact is code + declared params + data references. Its URL with params
  is a scenario someone can argue with.
- Code-first with an auto-generated params panel. Claude is the no-code layer,
  so the API must stay small, typed, and the data catalog discoverable.
- Growth comes from **link-preview images** (maps spread as images; every
  artifact and param combination gets one), **forks with credit**
  ("forked from @x"), and **embeds** with param overrides.

## Timing

The 2026 midterms just happened; certified House/Senate/governor results land
over the next month or two. Being first with clean 2026 county and CD data plus
"compare with 2024" is the launch hook. 2028 primaries start roughly 14 months out.

## Risks

- **Fake results maps.** Projections are labeled "Model, not results" in the
  frame and in previews, with base election and scenario; not removable.
- **Live results** are a different business (AP pricing). Stay out.
- **Licenses.** Every table carries source and license; credits are shown
  automatically.
