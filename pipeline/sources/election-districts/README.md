# Congressional districts by election

Run `pnpm --filter @models/pipeline build:districts` with curl, unzip and pnpm.
The first run needs network access. The script checks the [pinned sources](inputs.json)
by SHA-256, uses Mapshaper 0.8.10 and writes Albers USA TopoJSON under
`pipeline/dist/election-districts/`. Each file is named for the **election
year**. Each contains the 435 voting districts plus DC's delegate district.
Only voting seats appear in `plans.json`.

The [Census cartographic boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/carto-boundary-file.html)
supply the 115th, 116th, 118th and 119th Congress national files. Two
years require substitutions. Both use the preceding national file for
unchanged states and clip replacements to its shoreline for display.

- [2020](https://www.census.gov/programs-surveys/decennial-census/about/rdo/congressional-districts.117th_Congress.html)
  uses the [North Carolina General Assembly's 2019 congressional plan](https://www.ncleg.gov/redistricting)
  in place of the state's 116th Congress districts.
- [2026](https://www.census.gov/programs-surveys/decennial-census/about/rdo/congressional-districts.html)
  uses [120th Congress TIGER/Line files](https://www2.census.gov/geo/tiger/TIGER2026/CD/)
  for the nine states listed in the Census Bureau's election update.
  Missouri retains its 2024 plan.

The IDs are state FIPS plus a two-digit district number, with 00 at large.
The crosswalk in `plans.json` maps each election and ID to a common plan
key. The only matches have weight one. We conservatively exclude every seat
in states with boundary updates in
[2018](https://www.census.gov/programs-surveys/decennial-census/about/rdo/congressional-districts.116th_Congress.html),
2020, [2024](https://www.census.gov/programs-surveys/decennial-census/about/rdo/congressional-districts.119th_Congress.html)
and 2026 from comparisons across that change. Across 2022 we only carry
through states that remained at large. Check the resulting keys before
subtracting margins. The shapes are simplified for display and must not
be used to apportion votes.
