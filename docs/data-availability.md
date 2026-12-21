# US general election data availability

**2016–2026 is the first priority.** The minimum for this period is public
county-level vote counts for every US House district, presidential election,
US Senate race and governor's race across all 50 states, including odd-year
elections. Include DC for president.

As of 2026-12-20, the public build covers parts of three presidential elections.
You can compare **3,104 reporting units** across 2016, 2020 and 2024.
The [national 2026 build](../pipeline/README.md#national-2026-snapshot)
has **481 local contests in 48 states**. House, Senate and governor returns
are still missing from the public build.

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
a local build has them. **MN only** marks local Minnesota coverage.
**Gap** means no build supplies returns for that office and year.
**—** means no regularly scheduled election.
The table groups older years with identical coverage. Track special elections
separately when adding them so they never displace regular races.

| Year | US House by district | President | US Senate | Governor |
| --- | --- | --- | --- | --- |
| 2026 | Local 416/435 | — | Local 32/35 | Local 33/36 |
| 2025 | — | — | — | Gap |
| 2024 | MN only | Partial | MN only | Gap |
| 2023 | — | — | — | Gap |
| 2022 | MN only | — | Gap | MN only |
| 2021 | — | — | — | Gap |
| 2020 | MN only | Partial | MN only | Gap |
| 2019 | — | — | — | Gap |
| 2018 | MN only | — | MN only | MN only |
| 2017 | — | — | — | Gap |
| 2016 | MN only | Partial | Gap | Gap |
| 2008, 2012 | Gap | Local | Gap | Gap |
| 2010, 2014 | Gap | — | Gap | Gap |
| 2009, 2011, 2013, 2015 | — | — | — | Gap |
| 2000, 2004 | Gap | Gap | Gap | Gap |
| 2002, 2006 | Gap | — | Gap | Gap |
| 2001, 2003, 2005, 2007 | — | — | — | Gap |

### 2026 across all 50 states

The [Call the Map download](https://www.callthemap.com/results/data)
includes county detail for all 506 races in the 2026 inventory, including
the Florida and Ohio Senate specials. Some counts come from
[civicAPI](https://civicapi.org/). The local build compares county sums
with race totals by party and overall. All tracked races pass in 35 states,
some pass in 13, and none pass yet in Alaska or Rhode Island.

**These counts are provisional.** Of the 481 races that reconcile, 265
have at least one unit marked unfinished. Check final state canvasses and
district coverage before public release. The table lists the first reason
each of the other 25 races was held.

| Reason | Races to resolve |
| --- | --- |
| Reporting units need a verified match | Alaska House, Senate and governor |
| County sums differ from the contest total | CO-07, CT-02, CT-03, FL-02, IN-04, MI-02, MI-06, NC-01, NV-04, RI-01, RI-02, TN-06, TX-10, VA-07 and Rhode Island Senate |
| Party sums differ even though totals agree | LA-01, LA-03, LA-04, Montana Senate, Arizona and Rhode Island governor |
| Uncontested seat without a reported count | FL-10 |

### Tier 1 cross-checks and next steps

The [Minnesota pilot](../pipeline/README.md#minnesota-general-elections)
independently reproduced all ten Minnesota tables in the national 2026
build. Its six general elections cover 48 House races, five Senate races
(including the 2018 special), three governor races and three presidential
races. Each election has 99 county–district pairs across 87 counties.
Every candidate sum matches the corresponding state or district file.
Presidential counts also agree with the public MEDSL tables for all 261
county-year comparisons. The [2026 source](https://electionresults.sos.mn.gov/Select/MediaFiles/Index?ersElectionId=201)
labels its results unofficial. Agreement between files does not establish
certification.

| Next work | What to verify |
| --- | --- |
| Prepare Minnesota for public use | Check final canvasses, resolve redistribution rights and retain source versions for each correction. Verify the election-year district plan before showing district boundaries. |
| Resolve 2026 holds | Start with Alaska and Rhode Island. Fetch state returns for the 25 held races, preserve statewide-only ballots and check individual candidate counts where the county file groups them. |
| Backfill 2016–2024 | Check [MIT Election Lab precinct returns](https://electionlab.mit.edu/data) against state totals. For split counties, require district identifiers. Avoid counting both total and component vote modes. Source odd-year governor races separately. |
| Close presidential gaps | Reaggregate Connecticut town returns into planning regions. Find compatible Alaska reporting units for 2016 and 2020 or keep those results on their original geography. |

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
and compare the manifests under `pipeline/dist/demo/` (public),
`pipeline/dist/` (archive), `pipeline/dist/minnesota/` (local pilot)
and `pipeline/dist/general-2026/` (national snapshot). Use the latter's
`coverage.json` for per-race holds and unfinished units.
Check the reporting IDs in the Arrow
files against the expected units for each race. Update the date, split any
year groups whose coverage now differs, and list remaining gaps alongside
the source. Exclude fictional tables and story fixtures.
