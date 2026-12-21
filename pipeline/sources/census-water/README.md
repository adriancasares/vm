# Census water

Rivers, bays and lakes the map draws over everything else, in the page
background color, so the East River or Lake Pontchartrain reads as water even
though the land shapes cover it.

Source: Census Bureau TIGER/Line 2024 area water, one file per county
(public domain). `inputs.json` pins every file by SHA-256; a state with no pins
is listed from the Census directory, downloaded and pinned on its first build.

```sh
pnpm --filter @models/pipeline build:water            # every state, then national
pnpm --filter @models/pipeline build:water NY,NJ      # some states
pnpm --filter @models/pipeline build:water --install  # copy into apps/components/public/geo/water
```

Downloads go to `raw/census-water` (about 1.1 GB for every county) and output
to `dist/census-water`.

| File | What it keeps | Simplified |
| --- | --- | --- |
| `state/<fips>.topojson` | Water over 0.5 km² (`--min`) | 100 m (`--interval`), like the state shapes |
| `national.topojson` | Water over 50 km² (`--national-min`) | 1500 m (`--national`), like the national shapes |

Each file has one object, `water`, whose features carry `state`. The map draws
national water everywhere and swaps in a focused state's own file. Water is
not a geography: it has no ids or vintage, isn't cut to match the land and
needs no edge checks. Water past the coast lands on background-colored ocean.
Counties split water at their lines, so the build snaps and dissolves before
dropping small pieces.
