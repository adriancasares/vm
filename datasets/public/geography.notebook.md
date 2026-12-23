+++
title = "US map geography"
+++

# Joining a table to the map

These reference tables follow the national shape order. Join by string `id` within one level and vintage. The `parent` column points to a two-digit state FIPS code. The source is the Models reporting geography adapted from [Census boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/carto-boundary-file.html).

## States and DC

The `us-2024` table includes postal abbreviations and electoral votes under each census apportionment. Use `ev_2000` for 2004–2008, `ev_2010` for 2012–2020 and `ev_2020` for 2024–2028.

```input id="states" ref="datasets/USStates2024@1"
```

## County reporting units

The `reporting-2024` table uses five-digit IDs, Connecticut planning regions and Alaska House districts (`02-HD01` through `02-HD40`). Treat unmatched IDs as missing.

```input id="counties" ref="datasets/USCounty2024@1"
```

## Congressional districts

The 119th Congress table includes DC's delegate district. Preserve all four digits. A district with the same number in another election can cover different territory.

```input id="districts" ref="datasets/USHouseCD119@1"
```

## Comparing House districts

The [Census redistricting program](https://www.census.gov/programs-surveys/decennial-census/about/rdo/congressional-districts.html) and the North Carolina 2019 plan inform this conservative comparison. Match voting districts across elections only when `plan` agrees. A change in a state can break matches for all its seats. Across 2022 only unchanged at-large states carry through. Do not use the keys to apportion votes.

```input id="plans" ref="datasets/USHousePlans@1"
```
