# Census shapes

Builds every boundary shape file the map uses from the Census Bureau's 2024
cartographic boundary files (1:500,000,
[county](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_500k.zip)
and [119th Congress](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_cd119_500k.zip),
public domain). [inputs.json](inputs.json) pins both downloads by SHA-256.

```sh
pnpm --filter @models/pipeline build:shapes                 # every state + national files
pnpm --filter @models/pipeline build:shapes -- NY,MD        # just these states (+ national)
pnpm --filter @models/pipeline build:shapes -- --install    # copy into apps/components/public/geo/shapes
```

Needs curl, unzip and network access for the first run. Downloads go to
`pipeline/raw/census-shapes/`, output to `pipeline/dist/census-shapes/`.

1. Mapshaper 0.8.10 imports counties and districts into **one topology**,
   snapping near-identical points. Kalawao (15005) joins Maui (15009), as in
   the reporting units. County gaps and overlaps are cleaned, districts are
   cut to county land and everything is projected once with `albersusa`.
   Water-only `ZZ` districts are dropped.
2. Each state file `state/<fips>.topojson` holds `counties` and `cds`,
   simplified together (`--interval`, meters, default 100) and quantized to
   about 7 m.
3. `national.topojson` (`counties`, `states`) and `cd.topojson` (`cds`) are
   simplified more (`--national`, default 1500). States are dissolved from
   counties, so state lines are county lines.

Counties, districts and states therefore share one shoreline in every file,
and a district line that follows a county line is the same line.

Alaska's reporting units are its 40 state House districts, which this source
lacks. The build keeps the current Alaska shapes and draws its at-large
district as the whole state.

The build fails unless every file keeps the ids, names and feature order of
the shapes it replaces (geography tables follow national shape order) and
counties and districts have exactly the same outer edge. It prints point
counts, mean segment length and sizes next to the current files.
