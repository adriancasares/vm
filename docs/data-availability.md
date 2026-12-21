# US general election data availability

**2016–2026 is the first priority.** The minimum for this period is public
county-level vote counts for every US House district, presidential election,
US Senate race and governor's race, including odd-year elections.

As of 2026-12-20, the public build covers parts of three presidential elections.
You can compare **3,104 reporting units** across 2016, 2020 and 2024.
No House, Senate or governor returns ship in either current build.

## Priorities

| Tier | Years | Proposed order of work |
| --- | --- | --- |
| 1 | 2016–2026 | Start with 2026 and a 2024 comparison. Fill the remaining races and county gaps across the period. |
| 2 | 2008–2016 | Extend the public presidential series to 2012 and 2008, then backfill House, Senate and governor. |
| 3 | 2000–2007 | Inventory sources and boundary changes, starting with the 2000 and 2004 presidential elections. |

2016 anchors both recent series. Track it once under Tier 1 and use the
same returns for Tier 2 comparisons.

## County coverage by election year

**Partial** means the public build has some returns. **Local** means only
the historical build has them. **Gap** means neither build supplies returns
for that office and year. **—** means no regularly scheduled election.
The table groups older years with identical coverage. Track special elections
separately when adding them so they never displace regular races.

| Year | US House by district | President | US Senate | Governor |
| --- | --- | --- | --- | --- |
| 2026 | Gap | — | Gap | Gap |
| 2025 | — | — | — | Gap |
| 2024 | Gap | Partial | Gap | Gap |
| 2023 | — | — | — | Gap |
| 2022 | Gap | — | Gap | Gap |
| 2021 | — | — | — | Gap |
| 2020 | Gap | Partial | Gap | Gap |
| 2019 | — | — | — | Gap |
| 2018 | Gap | — | Gap | Gap |
| 2017 | — | — | — | Gap |
| 2016 | Gap | Partial | Gap | Gap |
| 2008, 2012 | Gap | Local | Gap | Gap |
| 2010, 2014 | Gap | — | Gap | Gap |
| 2009, 2011, 2013, 2015 | — | — | — | Gap |
| 2000, 2004 | Gap | Gap | Gap | Gap |
| 2002, 2006 | Gap | — | Gap | Gap |
| 2001, 2003, 2005, 2007 | — | — | — | Gap |

### Presidential returns

Counts below are mapped rows out of 3,153 units in `reporting-2024`.
The [public MEDSL tables](../pipeline/README.md#public-county-results)
use IDs such as `president-2024-county`. The separate
[local archive](../pipeline/README.md#historical-source-notes) also has state
totals for all five elections. Its redistribution rights remain unverified.

| Year | Public build | Local archive | Missing from public build |
| --- | ---: | ---: | --- |
| 2024 | 3,144 | 3,153 | 9 Connecticut planning regions |
| 2016, 2020 | 3,104 each | 3,104 each | 9 Connecticut planning regions and 40 Alaska House districts |
| 2008, 2012 | None | 3,104 each | Entire election |

Alaska House districts serve as county-level reporting units here. Some
ballots are reported only statewide. Avoid deriving national totals from
these partial county tables.

### What counts as complete

- **House** needs returns for each county's portion of each congressional
  district (CD), including at-large seats. A county split across two CDs
  needs separate counts for both contests under that election's district
  plan. The existing 119th Congress shapes alone provide no returns.
- **President, Senate and governor** need every reporting unit in each
  contest's jurisdiction. Distinguish seats when a state has two races
  for the same office. The archived Senate data
  from 2016–2024 omits races and has a [known count error](../pipeline/README.md#historical-source-notes).
- **All offices** include uncontested races. Mark a cell **Complete** only
  after checking the full contest list, reconciling counts to official totals
  with statewide-only votes accounted for separately, and verifying geography,
  sources and redistribution rights
  under the [release rules](../pipeline/README.md#release-contract).
  Keep missing counts distinct from zero.

## Updating this page

When a release changes, [rebuild the datasets](../pipeline/README.md#local-dataset-releases)
and compare the tables in `pipeline/dist/demo/manifest.json` (public) and
`pipeline/dist/manifest.json` (local). Check the reporting IDs in the Arrow
files against the expected units for each race. Update the date, split any
year groups whose coverage now differs, and list remaining gaps alongside
the source. Exclude fictional tables and story fixtures.
