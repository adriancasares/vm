# Product direction and assessment

**Make it fast to turn a question about politics, elections or economics
into a finding another person can test.** The author should be able to
start with a question, a table or someone else's model. The reader should
open a link, see the same evidence, change an assumption and keep going
without asking the author for a spreadsheet.

Start with analysts who already share maps and charts. They can judge the
data and tell us when the tool changes what they discover. A newsroom also
needs a stable embed and correction history. A team using private files needs
the same workflow with an explicit audience and a review of every shared
field. These uses can share a notebook, a viewer and a catalog.

**Measure success by the share of questions that produce a checked link
another person changes or forks within seven days.** Measure time to the
first correct draft separately. Together these tell us whether we helped
both the analyst and the reader.

## The first release to test

Ask an agent **“Which way did Texas counties swing between 2016 and 2020?
Make something I can send to a colleague.”** Give it no file names, API
hints or styling prompt. A useful assistant notices that “which way” depends
on how you weight counties. It should calculate both answers before drawing
the map.

| Mean change in Democratic minus Republican presidential margin | Result across 254 matched counties |
| --- | ---: |
| Every county counts equally | −3.22 percentage points |
| Weight by votes cast in 2016 | +2.86 percentage points |
| Weight by votes cast in 2020 | +3.06 percentage points |

These are averages of county changes. To get the change in statewide
margin, aggregate the counts separately for each year. Tarrant County
accounts for about 0.62 points of the 6.08-point gap between the first
two averages. Even excluding it, the first two answers are −3.27 and +2.38.
The reversal is robust to that check. The data do not tell us which
individuals changed their votes.

The [runnable calculation](../examples/notebooks/texas-swing/weights.notebook.md)
uses three existing public tables. The [design brief](model-design.md#a-worked-design-brief)
shows how to present it. The remaining product test is whether an unfamiliar
agent can find the tables, surface the ambiguity, check the result and
produce a good draft, then a second person can reopen the chosen weighting
and fork the analysis. A prettier map alone would leave the most interesting
part of this question unanswered.

## Where the current system helps and where it stops

This is a local assessment of the December 23, 2026 tree at `c93e200`.
The numbers above were recomputed from the bundled Arrow tables. The
desktop and mobile library tests passed locally with synthetic accounts.
Production performance, agent success rates and user preferences remain
unmeasured.

| Step | What works | Where people still have to intervene |
| --- | --- | --- |
| Start | [Explore and My Library](../apps/web/app/routes/home.tsx) surface work, templates and stars. The host can open an artifact in a notebook. [MCP](../apps/web/app/server/api/mcp.ts) supports private model creation, editing and temporary forks. | The default [handoff](../apps/web/app/editor/ChatPrompt.tsx) starts from a saved draft. A client can have model access without notebook tools. Discovering a dataset, a compatible example and the right permissions takes separate steps. |
| Find evidence | The [catalog](../apps/web/app/server/api/publications.ts) supports text lookup, pins, download and forks. [Ten bundled releases](../datasets/public/releases.json) cover presidential data, geography and examples. | The [Markdown index](../apps/web/app/routes/datasets-md.ts) supplies links and pins. Neither the index nor the model tools answer “which table joins to this one, at what grain, and how many records will I lose?” |
| Compute | [Notebook tools](../apps/web/app/server/api/notebook-files.ts) can edit cells, run SQL and Python on a paired device and inspect rows. The planner resolves versions and reuses current results. | Setup is substantial for a first question. A prepared view needs just one bound table, yet a new join needs compute. [Hosted results](notebooks.md#free-up-space) have a 25 MiB budget. External URL changes are invisible to the planner. |
| Present | The [gallery](../apps/web/app/gallery/catalog.ts) has 18 examples. Theme roles, keyed maps, SVG fallback, controls and legends already exist. | All 18 compiled locally. An invented `TimeSeries` import from `@models/ui` also passed the [compiler](../packages/compile/src/compile.ts). Agent validation reports syntax and imports without showing layout, runtime behavior or factual errors. |
| Share | [Publication](../apps/web/app/server/api/publications.ts) checks revisions, reviewed tables and input freshness. Frozen outputs work with the worker off. Sharing the final output and sharing the source are distinct choices. | The [viewer](../apps/web/app/editor/LocalPreview.tsx) starts with empty parameter overrides. Historical publication views are owner-only. A URL to the latest publication cannot reliably reproduce a reader's scenario after edits. |
| Refresh | The [CLI](../packages/cli/README.md) checks raw files and expected results. The [map pipeline](../pipeline/README.md#release-contract) enforces keyed geography and vintages. | The host [bundles its own notebooks](../apps/web/app/server/catalog.ts) and [builds tables separately](../pipeline/publish/catalog.ts). The library [loads visible metadata in memory](../apps/web/app/server/library.ts). A web build and a full catalog scan are poor units of work for frequent releases. |
| Follow a feed | The [market adapters](../apps/web/app/server/markets/README.md) can compare Kalshi and Polymarket snapshots. One Polymarket outcome can drive an authorized model. | Hosted Polymarket reads are owner-restricted. Visible viewers poll, prices are ephemeral and no history or election replay is supplied. A public model does not confer access to the feed. |

### What the data audit changes

A local rebuild used the presidential recipes from `model-notebooks`
at `0390235`, the cached pinned source and the host's reporting units.
The extract (9,467 rows) and county tables (3,104 rows each for 2016
and 2020, 3,144 for 2024) matched the host in schema, order and values.
**All four Arrow files differed in bytes.** Use the logical contents to
test equivalence and the file digest to identify the exact object served.
Keep existing pins intact. The geography dependency still runs in the other
direction, so move one dataset family at a time.

The [election inventory](data-availability.md) accounts for 2,978 contests
locally. Its public comparison covers 3,104 of 3,153 reporting units across
all three presidential years. The backfill reports 784 House and Senate
total differences, and 273 tabulated 2026 contests have unfinished unit
flags. Track **found**, **reconciled**, **cleared for the audience** and
**reusable** separately. A useful partial release needs a precise scope.
Do not infer national totals from this sample.

## What to optimize

1. **Time to a defensible answer.** The agent should do the mechanical
   work of finding inputs, testing joins, trying a sensitivity check and
   rendering the result. Make those steps inspectable and editable. A
   reader can challenge one assumption without starting over.
2. **Cost of the next question.** Every reviewed source should make
   future work cheaper. Offer a fast path to use the result and a deeper
   path to fork the derivation. A new source should mainly require subject
   expertise, a recipe and tests. Measure the work required for its second
   refresh and its first independent reuse.
3. **Trust in what the link means.** Separate a saved scenario from a view
   following new data. Preserve the evidence available at the time, report
   corrections and show the scope of any missing or restricted inputs.
   Readers should need neither an authoring environment nor the author's
   credentials.

The [proposed roadmap](roadmap.md) splits the first public release into
an author pilot and a sharing test. It moves a live quote to an independent provider gate
and proposes a limited election replay pilot under the existing
[product decision](decisions.md#product). Neither change assumes approval
to distribute a feed.
