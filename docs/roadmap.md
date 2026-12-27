# Proposed roadmap and release gates

**Ship one reproducible, agent-built finding end to end first.** Then
make the same workflow cheap to repeat across datasets, publication dates
and eventually live updates. The [assessment](product.md) explains why.
This proposal replaces the previous sequencing that made an authorized
market quote the first launch requirement. Keep that verification as a
gate for market access. Start provider and election source reviews now
so they can proceed independently.

This was written before the site dropped its own editor, forks, uploads and
MCP access in December 2026. Steps that depend on them need a new plan around
the [CLI](../packages/cli/README.md).

| Release | A person can… | What must be true before widening access |
| --- | --- | --- |
| [1. Author pilot](#1-author-pilot) | Ask an ordinary question and get a checked, attractive Models draft. | Agents find the data and test an alternative explanation. Readers understand the result. |
| [2. Public scenarios](#2-public-scenarios) | Send the exact comparison and let a reader change it or fork it. | Two people recover the same numbers after a new release. Access rules still hold. |
| [3. Reusable data](#3-reusable-data) | Combine elections, demographics and economics, then inspect or change how a table was made. | A second author reproduces the result. Adding or refreshing a source needs no app deploy. |
| [4. History and markets](#4-history-and-markets) | Ask what was knowable at a past time and follow an authorized feed. | Corrections replay correctly. Each provider, field and audience is cleared and verified separately. |
| [5. Election replay and live pilot](#5-election-replay-and-live-pilot) | Rewind one jurisdiction minute by minute and distinguish returns from estimates. | Rehearsals, source approval, staffing and a tested stop procedure precede live use. |

The thresholds below are proposals. Measure the baseline before changing
agent defaults. Keep the prompt set, test inputs, timings, failure reasons
and reviewer scores with each release.
Revise targets explicitly between trials. A failure involving an incorrect
published result, hidden data loss or unauthorized disclosure blocks that
release regardless of its average score.

**First three changes, in order**

1. Record the baseline below with the current gallery and MCP grants. Save
   time spent on setup, data discovery, debugging and revision separately.
2. Give both clients the guide, a working example and read-only discovery
   for the three Texas inputs. Rerun before adding components. Compare the
   most common failures with the baseline.
3. Add export diagnostics and sandbox feedback. Verify one reviewed draft
   from question to link with a second reader, then implement fixed scenarios.
   Keep the catalog migration independently testable with row parity checks.

## 1. Author pilot

**Start with the Texas swing question.** Use the existing presidential pins,
one SQL join, one TSX view, one weighting choice and one challenge to the
conclusion. Use the [reference calculation](../examples/notebooks/texas-swing/weights.notebook.md)
to score the result. Texas appears in the design guide, so treat it as a
worked example. Give each client an unseen state on its second run and
verify the answer independently. Keep the answer out of the prompt.

### Make the good path the short path

1. **Start from intent.** Offer “Ask about this data” from a dataset, a
   model and an empty notebook. Return the current permissions, available
   compute and draft target up front. For a prepared public table, offer a
   ready-to-edit example with frozen output. Opening and exploring it should
   require no worker. For new joins, show setup time separately and explain
   which steps need a paired device. If setup dominates failures, test
   bounded SQL over approved public inputs before offering hosted Python.
2. **Give the agent the same context.** Supply the [design guide](model-design.md),
   runtime-specific exports and signatures, a complete relevant example,
   parameter conventions and a way to find and inspect dataset versions.
   Generate from the SDK, gallery and catalog once. Expose through MCP tool
   descriptions and read operations, editor handoff and Markdown for clients
   that only read pages. Include actual frame extensions such as
   [selectedTable](../apps/web/app/editor/file-data.ts). Keep access scoped.
3. **Make discovery part of the draft.** Show the baseline, how many rows
   matched and which assumptions matter. Suggest a short list of useful
   checks based on the question, such as reweighting, excluding a large
   contributor or shifting the observation window. Run a check, save the
   exact query and show what changed, including a null result. If scanning
   many groups, disclose the search and use another period to test the
   apparent pattern. Separate exploratory associations from forecasts.
4. **Let the agent inspect its work.** Check export names before rendering.
   Return sandbox errors, the controls actually registered, permitted
   screenshots at phone and desktop widths, overflow and a small interaction
   trace. Keep model rendering inside the sandbox and private inputs out of
   shared diagnostics. Review a patch against its base revision. Keep the
   previous preview on failure. Reuse conflict and revocation checks for
   unsaved suggestions from chat and MCP. Only the owner publishes.

### Decide what deserves a component

Start with three complete examples built from existing pieces. Use a map
with ranked contributions, a trend with an event and comparison period,
and a scenario with a baseline and an uncertainty range. Try composition
first. When two examples keep reimplementing the same behavior, promote
the smallest useful part. A reusable time-series chart is a likely first
addition for economics and markets.

Require a typed public export, plain inputs, sensible theme defaults, a
gallery example agents can retrieve, labels and keyboard access, narrow
layout, missing and extreme value tests, and a real agent task that uses
it. Keep joins and election assumptions in notebooks or examples. Rerun
old models against the supported runtime before promoting a new default.

### Pilot gate

Run five tasks twice in each of two configured agent clients, with fresh
sessions each time. Compare the same clients, versions, data access and
time limits with today's workflow and the proposed one. Include a generic
prompt without a platform hint. Record when the agent delivers a standalone
file, why it did so and whether it had a working Models connection.

| Task family | Evidence required |
| --- | --- |
| Texas and an unseen state | Both weighting methods, correct signs and units, a checked contributor and an editable assumption |
| County comparison with omissions | 3,104 shared units across 2016–2024, 49 unmatched against the reference, no claim of full US coverage |
| Private projection upload | Shuffling rows preserves the map. Missing, zero and unknown IDs have distinct treatment. No private rows escape. |
| Economic trend using a labeled fixture | Correct period, units and revised value at two cutoffs. No fabricated observations. |
| Change a public example | Preserve unrelated work, handle a conflicting edit, return a working draft or review link and keep publication unchanged. |

- Aim for **18 of 20** usable drafts within ten minutes from prompt on a
  configured account, at least three of four per family. Count any manual code repair as a failed
  attempt. Report time to first correct result, review-ready
  draft, tool calls, costs and cold setup separately. Require a lower median
  time to a correct draft than baseline at equal or better correctness.
- A usable draft must match reference calculations, show sources and limits,
  respond to controls, pass the [design checks](model-design.md#check-before-handing-over)
  and open as editable work in Models. Test the actual deployed host and
  isolated frame together before inviting external authors.
- Give five unfamiliar readers the pilot without narration. Within one
  minute at least four should identify the claim, change the intended input
  and explain the effect and one limitation. Record which screen confused
  them. A passed compile or a favorable visual rating cannot replace this.

## 2. Public scenarios

Keep the ordinary publication URL for the latest version. Add **Copy this
scenario** for a fixed version and **Follow updates** for a moving view.
The host should explain which the reader opened, credit the parent and
offer **Change assumptions**, **See calculation** and **Fork** where allowed.
Keep a visible source, as-of time, coverage and model label in the host,
thumbnail and embed. Share the same state across all three surfaces.

A scenario should pin the approved publication, code and [runtime](runtime-versioning.md),
resolved tables and shapes, parameters including defaults, and any time
cutoff or simulation seed it needs. Validate values against the schema.
Freeze nondeterministic outputs or flag a view as non-replayable. Use an
opaque reference for private state. Exclude credentials, private file
tickets and restricted values from URLs, crawlers and previews.

**Gate.** Publish A, change a control, copy the link, publish B with changed
defaults and data, then open both links signed out with the worker off.
Check the original headline, selection, county values, labels and preview
against A. Latest must show B. A fork must reproduce its parent before an
edit and diverge independently after one. Test a failed publish, restore,
withdrawal, stale tab, private and unlisted audiences, and two accounts
supplying different files. A withdrawn or unauthorized version fails
explicitly. Never substitute latest or expose owner history. Preserve the
existing rule for independent copies [already shared](notebooks.md#share-a-result).

For the reference map, target a useful first view within **3 seconds at
p75** over 30 cold mobile loads on a recorded device and network profile.
Measure through the first correct data marks and working control. Target
**200 ms at p95** from a parameter change to updated marks over 100 changes
without refetching inputs. Check SVG fallback, mobile and desktop. Add
automatic previews and embeds after exact reopening works.

## 3. Reusable data

Begin this work alongside the pilot with the three inputs it needs.
**Use the table** should attach a pin and show a sample immediately.
**How it was made** should reveal sources, transformations, exclusions
and checks. **Fork the recipe** should copy the permitted code and frozen
inputs. Label a result-only copy, a fork editable from a cleaned extract
and a complete raw rebuild distinctly. Show the first unavailable step
and what access it requires.

### One description for people, agents and refresh jobs

Index the same release metadata in Explore, the input chooser, Markdown
and MCP. Support search by question, measure, place, period and unit of
observation. Show compatible tables and models that used them. Before
joining, return candidate keys, cardinality, duplicate counts, matched
and unmatched examples on each side, coverage by weight and grain after
aggregation. Require an explicit decision for a many-to-many join,
incompatible boundary or different time basis.

| Each version records | Why the author needs it |
| --- | --- |
| Stable dataset ID, immutable version, columns, types, unit, universe, denominator, key and grain | Distinguish one row per county from one per county, contest and candidate. |
| Geography, vintage, crosswalk and weighting method where relevant | Reject a direct join across district plans. Label estimates and aggregate counts before deriving rates. |
| Observation period, first available time, ingestion time, revision, expected cadence and last successful check | Reconstruct what was known at a cutoff and flag late sources. |
| Source URL or query without secrets, input pins, recipe revision, environment, contents hash and object digest | Rebuild results and verify exactly which file was served. |
| Owner, permitted uses and audience, attribution, coverage, exceptions, validation report and correction history | Judge fitness for a use and explain which parts can be downloaded, copied or redistributed. |

Keep the [map manifest](../packages/data/src/manifest.ts) as a checked
projection for map-ready outputs. General tables need composite keys,
time and optional geography. A national monthly series should not need a
synthetic map ID. Materialize a narrow, keyed view for the frame.

### Migrate without breaking links

1. Make `model-notebooks` the authoring source for reviewed dataset
   recipes. Keep reusable source readers, boundary validation and release
   checks in the pipeline. Have a trusted build consume a pinned recipe,
   resolve raw inputs and emit candidate tables, metadata and a test report.
   Keep private recipes and raw backups out of the public build.
2. Compare the presidential family with the existing catalog by schema,
   ordered contents, geography and totals. Retain existing v1 objects.
   Publish changes under new versions. Move the county reference next,
   then remaining geography and examples. Remove duplicate recipes only
   after an independent rerun, a fork and a rollback pass.
3. Publish approved immutable objects to storage and switch a catalog
   pointer only after all checks pass. Index and page metadata server-side.
   Keep the web bundle small. Refresh only changed partitions and dependent
   outputs. Preserve old pins, notify followers of diffs and quarantine bad
   runs. Automate repeat checks for unchanged schemas and approved scopes.
   Route new rights, incompatible fields, anomalies and corrections to review.

### Expand around questions

For the first combined model ask whether the association between county
unemployment changes and presidential swing differs by education level.
Choose releases available by the declared cutoff, show losses at each
join, then compare equal counties with vote weighting. Let the reader
change the period and inspect outliers. Publish the joined table separately
so another author can test a different explanation.

| Next question | First sources and checks |
| --- | --- |
| Does education change the swing comparison? | Join a compatible county slice of [Census ACS five-year B15003](https://api.census.gov/data/2023/acs/acs5/groups/B15003.html). Show period, age 25+ denominator, estimate, margins of error and exclusions. Test population and vote weights separately. |
| Does local joblessness track swing? | Add [BLS local unemployment](https://www.bls.gov/lau/) by county and month. Compare like months, retain adjustment status and distinguish published rates from rates recomputed from counts. Test within-state comparisons and another cycle. |
| How did the outlook change after a revision? | Use a national economic series with [dated observations](https://fred.stlouisfed.org/docs/api/fred/series_observations.html). Compare then-available and revised values. Demonstrate a useful model without a map. |
| Does the pattern hold down ballot? | Start with the [Minnesota pilot](data-availability.md#tier-1-cross-checks-and-next-steps). Reconcile county portions to canvasses and election-year boundaries. Expand 2016–2026 by verified jurisdiction and office, then backfill. |

**Gate.** Two independent authors must find the relevant tables without
IDs, inspect the join, reproduce a published result from permitted inputs
and change a step. Run one three-source model and one standalone economics
model. Inject a duplicate key, a wrong vintage, a revised observation, a
missing file and an uncleared dependency. Each must be explained or
blocked before public promotion. Rebuild twice from pins. Exercise a
correction and a rollback without changing old links.

For each new source family, record engineering hours to first valid table,
manual minutes per refresh, failure rate, compute and storage costs, and
reuse by other authors. The next comparable source should require only a
recipe, metadata and fixtures. Replay ten routine updates without hand
edits or a web deploy before calling refresh automated.

## 4. History and markets

Use one scheduled or streaming collector per authorized source scope.
Retain raw observations only where allowed. Normalize once, deduplicate,
store time partitions and build queryable snapshots. Keep the time an
event happened separate from the time it became knowable and the time
Models received it. A historical query must never use a later correction.
Serve a bounded table to notebooks and a current value plus status to the
frame. Preserve manual overrides.

- For **Kalshi**, preserve ticker, side and settlement terms. Exercise
  the [historical cutoffs](https://docs.kalshi.com/getting_started/historical_data)
  and reconcile [book snapshots and changes](https://docs.kalshi.com/websockets/orderbook-updates).
- For **Polymarket**, preserve event, condition and outcome token as text.
  Distinguish [token price history](https://docs.polymarket.com/api-reference/markets/get-a-tokens-price-history)
  from observed [live book events](https://docs.polymarket.com/market-data/realtime-data).
- Start with contract search, resolution rules, status, bid, ask, spread,
  last trade and volume where supplied. Add timestamped trades, sizes,
  depth and minute summaries with gap flags as separate datasets. Never
  infer historical depth from a price series. Compare only outcomes with
  reviewed definitions, deadlines and settlement rules. Label quoted prices
  as market observations. Test forecast calibration separately.

**Gate per provider.** Record permitted collection, retention, display,
derivation and redistribution by audience before enabling each use. Test
a real authorized update through the deployed sandbox without republishing.
Verify a denied viewer, revocation, a one-sided book, outage, stale quote,
contract closure, mismatched rules and reconnect across a gap. Reconcile
a sampled interval to the provider. Historical and live values must agree
at the same cutoff where both exist. If retention is unavailable, disable
replay for that input. Synthetic tests permit development only.

## 5. Election replay and live pilot

Start with an annotated simulation and then an authorized recorded feed for
one jurisdiction. A final results table cannot reconstruct election night.
The existing [decision](decisions.md#product) excludes a public live
results service. Revisit it explicitly before a live pilot. Keep race calls
outside this plan.

- Store each permitted report with source, contest, round, candidate,
  reporting unit, vintage, stable report ID, revision and timestamps. Know
  whether updates are cumulative or incremental. A downward correction is
  valid. Never add two cumulative reports or silently turn missing into zero.
- Preserve an append-only history and periodic checkpoints. Rebuild changed
  partitions, publish a validated snapshot and distribute cached updates.
  Show source time, last checked, last change and reporting status. Readers
  can pause, rewind a minute or resume. No per-viewer upstream fetches or
  per-minute reruns of arbitrary notebooks.
- Label observed unofficial counts, estimates and certified releases
  separately. Retain a correction log. Keep independent source health,
  backoff, rate ceilings, cost limits and a stop switch. Assign a named
  operator and backup for each live window.

**Gate.** Rehearse twice at 10× the measured peak update rate with the
planned concurrent audience and a recorded cost ceiling. Repeat with 10×
the readers and verify that upstream requests stay flat for the same
subscription scope. Inject duplicate, late, missing, corrected and
out-of-order reports plus a collector restart.
Compare every minute against an independently calculated fixture. Replay
must reproduce every checkpoint exactly, and final totals must reconcile
to the source with separate units accounted for. Verify recovery from a
checkpoint and a later canvass correction.

Target a **p95 of 60 seconds** from a new report becoming available upstream
to its appearance in the viewer for sources with observable availability.
Report source delay and internal processing separately. If availability is
unknown, report receipt-to-screen only. Mark two missed one-minute checks
as stale, show the last verified time and stop updating on failed integrity
checks. An unchanged but healthy source is distinct from a failed check.
Expand one jurisdiction at a time only after the source, operator,
cost and correction gates pass.

## What counts as complete

| Scope | Required evidence |
| --- | --- |
| Model | Reproducible baseline and sensitivity check, declared audience, working link, legible views, clear limitations. For a predictive claim, add a time-separated backtest against a simple baseline and report error and calibration where applicable. |
| Dataset | Declared universe, observed and excluded counts, valid keys and units, reproducible permitted steps and documented rights. A reviewed partial table keeps its partial label. Use the [office-specific rules](data-availability.md#what-counts-as-complete) for full election coverage. |
| Release | Record the tested build and data pins, owner, audience, expected vs actual results, known gaps, rollback target and who can stop it. Keep local, simulated, deployed and independently reproduced evidence distinct. |
| Product | Track the fraction of started questions that yield a checked link another person opens and changes or forks within seven days. Separate author abandonment, access failures, reader comprehension and repeat use. Count independent reuse of a dataset or recipe alongside model creation. |

Review these results before adding more components, feeds or infrastructure.
If authors finish but readers cannot explain the finding, improve the
default presentation. If agents keep cleaning the same input, promote the
transformation to a reviewed dataset. If a source breaks repeatedly, fix its
checks and recovery before adding another jurisdiction.
