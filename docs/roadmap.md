# Proposed release scope and roadmap

## Now — publish one working model from a file

An author signs in, uploads a table, turns a column into an interactive US
map and publishes a link. A reader opens it in a fresh browser and changes
an assumption without installing anything.

The [playground](../apps/web/playground/README.md) already runs editable
examples. The [authenticated app](../apps/web/README.md) has file storage
and sharing, but its editor and model access to uploaded tables still depend
on a local preview server. Start by getting one saved model to run on the
deployed viewer. Use the existing synthetic example to isolate that work
from data licensing and upload support.

| Track | Work for this release | How to verify |
| --- | --- | --- |
| Artifact platform | Enable the hosted editor, compile saved source for publication, store the output and serve it through the [sandbox Worker](../workers/usercontent/README.md). | A signed-out reader sees the published revision. A broken edit can be saved and cannot replace it. |
| Data and geography | Connect the hosted sandbox to public CSV and JSON tables and to files explicitly selected by each viewer. Keep file and model publication independent. | Two accounts use the same template with different private files. Neither sees the other's rows. Making a public file private blocks new reads. |
| Maps and UI | Add one editable map starter with a geographic ID column, a value column and a slider. Show missing and unmatched IDs. | Reordering the rows leaves the map unchanged. A missing value stays distinct from zero. Moving the slider updates the map without refetching the file. |

Keep server rendering for the surrounding page and run interactive model
code in the browser sandbox. Use the author's cover for link previews.
User uploads remain files only. An official election release can follow
independently once redistribution rights and coverage are verified.

## Next — make scenarios reproducible

- Restore declared controls from a shared URL. Offer a pinned model and
  dataset revision so readers can revisit a scenario after an update.
- Add a verified historical election dataset and a comparison example.
  Expand controls and charts where the example needs them.
- Add forks with attribution and an embed view for published models.

## Later — add infrastructure when a model needs it

| Consider when | Candidate work |
| --- | --- |
| Many viewers repeat the same expensive calculation | Materialize a derived table when its inputs change or on a schedule. Start with managed operations. Evaluate isolated author-written transformations and compute limits separately. |
| Measurements show a slow first map render | Generate a cached default view at publish time. Keep arbitrary user code out of the trusted host. |
| A permitted feed needs faster updates than polling | Share upstream subscriptions, deliver a current snapshot and send subsequent changes over WebSockets. Evaluate Durable Objects for distribution. |
| Authors need to distribute more complex work | Multi-file authoring and automatic scenario-specific preview images. |

The private [market comparison](../apps/web/app/server/markets/README.md)
can stay separate. It defaults to sample quotes and supports opt-in polling.
Connecting prices to models or redistributing a shared feed requires a
provider-specific permissions review. Neither blocks the file-based release.
