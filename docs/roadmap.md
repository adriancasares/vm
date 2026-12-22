# Proposed release scope and roadmap

## Now — publish a model with file and prediction market inputs

**The first release needs one live prediction market that model code can
read.** An author can upload a table, select a market outcome and publish
an interactive model. A reader opens the link and changes an assumption.

For example, an author uploads two sets of state projections and picks a
market on which scenario will occur. The model uses the current midpoint
as a starting weight. Readers can move a slider to try their own weight,
then switch back to the market price.

### Implementation status

The [host](../apps/web/README.md) and [sandbox](../workers/usercontent/README.md)
now support single-file releases, public and viewer-selected tables, and
a state map with optional Polymarket weights. Local browser tests exercise
publishing and quote changes with simulated prices. **Release verification
remains open.** Deploy both Workers and verify an authorized live market
updates in a published model without changing its revision.

### Prediction market input

- Start with **Polymarket** as the proposed first provider. Verify that the
  intended model access and display are permitted before enabling it.
  Use Kalshi instead if it is cleared first. We only need one for launch.
- Let authors select an outcome and bind it to a named input. Expose the
  bid, ask, midpoint, time checked and availability to the sandbox.
  Keep credentials in the host. Enforce access for each viewer.
- Fetch on open and refresh once a minute while visible. Mark stale data,
  leave the midpoint empty when either side is missing and offer a manual
  value. Preserve a reader's override across updates.
- Verify a deployed model updates from a real authorized quote without
  republishing. Test outages with fixtures. The existing private
  [comparison page](../apps/web/app/server/markets/README.md) and simulated
  quotes alone do not meet this milestone.

### Publishing, data and maps

The [playground](../apps/web/playground/README.md) remains independent
of sign-in, publishing and live inputs. Use the authenticated app for
the following release checks.

| Track | Work for this release | How to verify |
| --- | --- | --- |
| Artifact platform | Enable the hosted editor, compile saved source for publication, store the output and serve it through the [sandbox Worker](../workers/usercontent/README.md). | A signed-out reader sees the published revision. A broken edit can be saved and cannot replace it. |
| Data and geography | Connect the hosted sandbox to public CSV and JSON tables and to files explicitly selected by each viewer. Keep file and model publication independent. | Two accounts use the same template with different private files. Neither sees the other's rows. Making a public file private blocks new reads. |
| Maps and UI | Add one editable map starter with a geographic ID column, a value column and a slider. Show missing and unmatched IDs. | Reordering the rows leaves the map unchanged. A missing value stays distinct from zero. Moving the slider updates the map without refetching the file. |

Keep server rendering for the surrounding page and run interactive model
code in the browser sandbox. Use the author's cover for link previews.
User uploads remain files only. An official election release can follow
independently once redistribution rights and coverage are verified.

## Notebook development

[Private notebooks](notebooks.md) can run the county clustering example
on a personal worker. The current milestone covers explicit dependencies,
GitHub and local imports, source ZIP export, agent grants, result previews and private copies
that use the existing publication flows. Further work includes tracking
multiple versions per upload, two-way Git integration and
supporting larger published tables without embedding them in TSX.
Live election feeds, replay and hosted compute remain separate projects.

## Next — make scenarios reproducible

- Restore declared controls from a shared URL. Offer a pinned model and
  dataset revision so readers can revisit a scenario after an update.
- Prioritize [2016–2026 county returns](data-availability.md) for House,
  president, Senate and governor. Start with a 2026 comparison against 2024.
  Expand controls and charts where the example needs them.
- Add forks with attribution and an embed view for published models.

## Later — make MCP the primary interface for agents

Every operation available to an agent should work through the Models MCP
server. A configured client should be able to discover and use those
capabilities without opening the editor or copying a prompt.

Today, [`/mcp`](../apps/web/README.md#editing-a-model-url) supports starting
an edit from a model ID, reading and validating changes, saving a draft
and creating a private model according to the connection’s permissions.
Temporary public forks have a live preview and a review step. [One-time chat](../apps/web/README.md#one-time-chat-replies)
separately supports reading an editor snapshot and suggesting an edit.

- Close that gap first. Let an MCP client read a snapshot the author
  explicitly shares, including unsaved changes, and submit a suggestion
  for review without needing permission to save the draft.
- Define each operation once. Share its input schema, permission checks
  and behavior across MCP, the editor and quick chat. Use standard MCP
  tools for actions, resources for readable context and prompts for
  reusable instructions.
- Keep **Add agents** as a shortcut to the saved model. The editor shows
  connected accounts and offers one prompt for ChatGPT and Claude on the
  web and desktop.

**How to verify** — Submit the same proposed edit through an MCP client
and the one-time chat API. Both should flag changes made since the snapshot
and leave the saved draft and published revision untouched until review.
Verify that expired or revoked access fails on both paths.

## Later — add infrastructure when a model needs it

| Consider when | Candidate work |
| --- | --- |
| Many viewers repeat the same expensive calculation | Materialize a derived table when its inputs change or on a schedule. Start with managed operations. Evaluate isolated author-written transformations and compute limits separately. |
| Measurements show a slow first map render | Generate a cached default view at publish time. Keep arbitrary user code out of the trusted host. |
| The first market needs faster updates than polling | Share upstream subscriptions, deliver a current snapshot and send changes over WebSockets. Evaluate Durable Objects for distribution. |
| Authors need cross-market comparisons inside models | Add a second provider and match outcomes by question, deadline and settlement rules. |
| Authors need to distribute more complex work | Multi-file authoring and automatic scenario-specific preview images. |
