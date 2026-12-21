# US general election data availability

**2016–2026 is the first priority.** The minimum for this period is public
county-level vote counts for every US House district, presidential election,
US Senate race and governor's race across all 50 states, including odd-year
elections. Include DC for president.

As of 2026-12-20, the public build covers parts of three presidential elections.
You can compare **3,104 reporting units** across 2016, 2020 and 2024.
The [national 2026 build](../pipeline/README.md#national-2026-snapshot)
accounts for **506 of 506 contests across all 50 states**. It has 505
provisional county tables and one unopposed outcome without a vote count.
House, Senate and governor returns are still missing from the public build.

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
| 2026 | Local 434 tables + 1 unopposed | — | Local 35/35 | Local 36/36 |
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

The [Call the Map download](https://www.callthemap.com/results/data),
with counts in part from [civicAPI](https://civicapi.org/), covers 435
voting House seats, 35 Senate races including the Florida and Ohio specials,
and 36 governor races. We checked 8,445 county or county-part rows against
the pinned contest totals. All 505 tabulated contests balance exactly for
Democratic, Republican and other votes, including separately reported
ballots. [Florida lists FL-10 as elected unopposed](https://dos.elections.myflorida.com/candidates/CanList.asp?OfficeGroup=ALL&StatusCode=ALL&cboSortBy=Name&elecID=20261103-GEN).
The outcome record names Maxwell Frost. No vote table exists for that seat.

#### What blocked the original 25 races

The first pass held 15 races for total differences, six for party differences,
three for Alaska geography and one for missing counts. These were the first
checks to fail. Some races had more than one issue.

| Cause | How the build handles it |
| --- | --- |
| 12 House races missing one county portion apiece | Restore the reported counts below. No county receives a calculated remainder. |
| Three Rhode Island federal races | Keep the state's separate Federal reporting unit outside the map. It contains 462 votes in RI-01, 317 in RI-02 and 778 for Senate. |
| Six races with correct totals but incorrect party sums | Sum all candidate lines for AZ and RI governor, MT Senate and LA-01, LA-03 and LA-04. The national county file compares two candidates and combines the rest. In Montana that hid all 59,984 Democratic votes. |
| Three Alaska races | Match all 40 state House districts to the state's precinct file. Sum all candidates by party. Keep HD99 overseas votes separate for US House (264) and Senate (265). |
| FL-10 | Record the unopposed outcome. Never turn an absent count into zero votes. |

| House seat | Missing portion | Votes | Source |
| --- | --- | ---: | --- |
| CO-07 | Weld | 2 | [Pushbuild](https://github.com/pushbuild/us-2026-election-results) |
| CT-02 | South Central Connecticut | 9,437 | [Connecticut town returns](https://ctemspublic.tgstg.net/) |
| CT-03 | Greater Bridgeport | 19,632 | [Connecticut town returns](https://ctemspublic.tgstg.net/) |
| FL-02 | Lafayette | 117 | [Pushbuild](https://github.com/pushbuild/us-2026-election-results) |
| IN-04 | Howard | 383 | [Indiana election results](https://enr.indianavoters.in.gov/site/data/OffCatC_1005_A.json) |
| MI-02 | Ottawa | 1,066 | [Electoral Meridian](https://electoralmeridian.org/michigan/ottawa-county/) |
| MI-06 | Monroe | 1,075 | [Monroe County](https://app.enhancedvoting.com/results/public/monroe-county-mi/elections/November2026Election) |
| NC-01 | Onslow | 2,173 | [North Carolina precincts](https://s3.amazonaws.com/dl.ncsbe.gov/ENRS/2026_11_03/results_pct_20261103.zip) |
| NV-04 | Churchill | 1 | [Electoral Meridian](https://electoralmeridian.org/nevada/churchill-county/) |
| TN-06 | Rhea | 69 | [Electoral Meridian](https://electoralmeridian.org/tennessee/rhea-county/) |
| TX-10 | Bastrop | 660 | [Pushbuild](https://github.com/pushbuild/us-2026-election-results) |
| VA-07 | Albemarle | 28 | [Virginia results](https://enr.elections.virginia.gov/results/public/api/elections/Virginia/2026-November-General/data/ballot-item/01000000-f030-c43d-3092-08df1fee52f4) |

#### What still blocks public release

Of 505 tabulated contests, the source labels 367 final and 138 called.
**273** have at least one county marked unfinished, including 179 labeled
final at the contest level. The earlier figure of 265 covered the first
481 tables. These fields describe different levels of reporting. The absence
of an unfinished flag can also mean the source supplied no status.

Compare the snapshot with final state canvasses, verify county portions
against the actual 2026 district plans and review redistribution rights for
the [additional sources](../pipeline/sources/returns2026/inputs.json).
Some supplements use earlier unofficial reports. The bundled 119th Congress
shapes cannot establish 2026 district membership. Treat all tables as local
and provisional until these checks pass.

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
| Verify 2026 results | Start with the 138 called contests and the 179 final contests with conflicting unit flags. Pin any later corrections separately. |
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
