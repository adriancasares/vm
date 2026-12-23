# Census water

Focused state and metro maps use this layer to refine the coastline in the
page background color. Inland lakes, reservoirs and rivers stay the color of
the surrounding districts. The national view uses only the base shapes.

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

## How the shoreline is built

1. Join bays and estuaries (`H2051`) with ocean and sea areas (`H2053`) across
   county lines. Include the New York Harbor tidal channels listed by TIGER
   `HYDROID` in [build.ts](build.ts). TIGER groups these with rivers, but they
   define the island shorelines around Manhattan and Brooklyn.
2. Split the result into connected bodies, project to Albers USA and simplify
   at 100 m (`--interval`). Clip to the state's own land from `geo/shapes/state`.
3. Keep bodies with more than 0.5 km² outside the land outline, then keep
   individual clipped parts over 0.5 km² inside it. The first check removes
   bays on inland lakes. The second removes tiny shoreline fragments.
   `--min` sets both thresholds in km².

States without qualifying shoreline detail have an empty `water` collection
so the same file pattern works for every state. Rebuild after changes to the
land shapes and review the harbor IDs when changing the TIGER vintage.
