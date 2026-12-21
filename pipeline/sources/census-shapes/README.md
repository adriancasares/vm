# Census shapes

Builds per-state county and congressional district shapes from the Census
Bureau's 2024 cartographic boundary files (1:500,000,
[county](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_500k.zip)
and [119th Congress](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_cd119_500k.zip),
public domain). [inputs.json](inputs.json) pins both downloads by SHA-256.

```sh
pnpm --filter @models/pipeline build:shapes            # NY, MD, FL, LA
pnpm --filter @models/pipeline build:shapes -- TX,CA --interval 50
```

Needs curl, unzip and network access for the first run. Downloads go to
`pipeline/raw/census-shapes/`. Output goes to
`pipeline/dist/census-shapes/state/<fips>.topojson`.

Each state file holds `counties` and `cds` in **one topology**. Mapshaper
0.8.10 imports both layers together, projects them with `albersusa` like the
current fixtures, and simplifies the shared arcs once (`interval`, in meters,
default 100). Counties and districts then have the same shoreline, and a
district line that follows a county line is the same line. Output is quantized
to about 7 m, like the current detail files. Water-only `ZZ` districts are
dropped.

The build fails a state unless:

- both layers have the same outer edge (state line and shoreline), and
- county IDs match the checked-in detail file and district IDs match the
  national `cd.topojson`.

It also prints point counts and mean segment length compared with the
current fixtures.

## Status

Prototype. The checked-in shapes in `apps/components/public/geo/shapes/`
are unchanged. Still to do before replacing them:

- All states. Alaska's reporting units are state House districts, which this
  source does not provide. Connecticut uses planning regions, which the 2024
  county file has.
- Matching national files, so state and national views share a shoreline.
- A `cd` entry in `shapes.detail` (same file, object `cds`) in
  [boundaries](../boundaries/index.ts) and the release.
