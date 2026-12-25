# Metro context

Built-up areas, highways, suburbs and neighborhoods for the 161 Census urban
areas over 250,000 people in the 50 states and DC. `<MetroDetail>` in
[@models/map](../../../packages/map/README.md) draws them.

```sh
pnpm --filter @models/pipeline fetch:metros              # download, safe to stop and repeat
pnpm --filter @models/pipeline build:metros              # every area, about 5 seconds
pnpm --filter @models/pipeline build:metros 63217 03817  # some areas, to try a change
pnpm --filter @models/pipeline build:metros --install    # every area, copied into apps/components/public/geo/metros
```

Downloads go to `raw/metro-context`. Output goes to `dist/metro-context`: an
`index.json` with each area's name, center and bounds, and one `<id>.json` per
area. Coordinates are the map's own Albers USA meters, with Hawaii moved into
its inset.

## Sources

| Source | Used for | License |
| --- | --- | --- |
| Census 2020 urban areas, TIGER/Line 2024 | Built-up areas and which metros to include | Public domain |
| Census 2020 places, from TIGERweb | Suburbs and their populations | Public domain |
| Overture Maps, pinned in [fetch.py](fetch.py) | Highways, city centers, neighborhoods | ODbL for highways, from OpenStreetMap. Overture lists the sources of its place names. |

`inputs.json` pins the Census files and the Overture index by SHA-256. The
Overture data itself is pinned by release name. Overture removes old releases,
so keep `raw/metro-context` or move to a newer release to rebuild.

The files are a database derived from OpenStreetMap. Show the credit wherever
they are drawn, and offer the files under the ODbL if you publish them.

## How each area is built

- **Highways** are motorways, and trunk roads that carry an interstate. Areas
  with few of those also get US highways. The two directions become one line,
  and lines that stop short of an interchange are joined to it. Three-digit
  interstates that start with an even digit are drawn as loops.
- **The outline** is smoothed and leaves out the shoreline, which the map
  already draws. `focus` is the same shape as polygons that reach the water, which
  the map keeps clear while it dims the rest. `urban` keeps the closer shape for the
  tinted style.
- **Suburbs** are places over 5,000 people, or over 1,000 where there are few.
  Other cities in the area's official name come first, then the largest.
- **Neighborhoods** need a Wikidata link, a sign that people use the name.
- **Spacing** is ranked here, once: each name carries the distance in km to the
  nearest one that outranks it. The map shows a name when that distance is wide
  enough on screen, so names don't change while panning.

[overrides.json](overrides.json) curates an area by its id: `center`, `places`
and `neighborhoods` in order of importance. `first` and `first_neighborhoods`
are how many of those always rank ahead of the rest. Only Atlanta has one so far.

## Review

The build checks each area's center, size, highway connections and names, and
that every point falls on land in its own state on the map. [review.json](review.json) lists
what it found. `problems` need a look. `notes` record where the sources have
little to show, such as an area with no neighborhood names.

Five areas are left with highway networks in separate pieces, and all five
look right on the map: McAllen, Fort Collins, Barnstable, Reading and Round Lake
Beach–McHenry. Their freeways run apart from each other or are linked by roads
that aren't freeways.
