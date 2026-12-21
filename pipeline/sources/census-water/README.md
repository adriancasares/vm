# Census water

Rivers, bays and lakes the map draws over a state when zoomed to it, in the
page background color, so the East River reads as water even though the land
shapes cover it. The national view draws none.

Source: Census Bureau TIGER/Line 2024 area water, one file per county
(public domain). `inputs.json` pins every file by SHA-256; a state with no pins
is listed from the Census directory, downloaded, tested and pinned on its first
build.

```sh
pnpm --filter @models/pipeline build:water            # every state
pnpm --filter @models/pipeline build:water NY,NJ      # some states
pnpm --filter @models/pipeline build:water --install  # every state, copied into apps/components/public/geo/water
```

Downloads go to `raw/census-water` (about 1.1 GB for every county) and output
to `dist/census-water/state/<fips>.topojson`: one object, `water`, whose
features carry `state`.

What each state file keeps:

- Water is merged by Census feature class and split into connected bodies, so
  a lake split by county lines is measured whole.
- Lakes and reservoirs over 100 km² (`--max-lake`) are dropped: Lake
  Okeechobee or the Great Salt Lake stays part of the districts around it.
  Rivers, bays and estuaries are kept at any size.
- Water under 0.5 km² (`--min`) is dropped.
- Simplified at 100 m (`--interval`), like the state shapes, then clipped to
  the state's own land from `geo/shapes/state`. Water never covers a neighbor,
  the sea or the Great Lakes, and the map draws state lines above it.

Water is not a geography: it has no ids or vintage. Rebuild it after the land
shapes change.
