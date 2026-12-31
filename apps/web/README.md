# apps/web

The [standalone playground](playground/README.md) runs editable drafts on a
dedicated static Worker. Its build, deploy and test commands are independent
of the authenticated app below. The host compiles and serves each release.

The trusted host on the main domain (`models.app`), **and** its API. One
Cloudflare Worker: React Router v8 (framework mode) server-renders the host
pages, `/api/*` lives in the same app, Better Auth handles sign-in. First-party
code, so it imports the SDK directly where it needs it; artifact code runs
in the sandboxed iframe served by `workers/usercontent` (a separate Worker on a
separate domain — never folded in here).

## Stack

| Piece | Choice |
|---|---|
| Framework | React Router v8 framework mode, SSR, `@cloudflare/vite-plugin` (dev runs in workerd) |
| Database | D1 via Kysely, behind `Store` (`app/server/store`) |
| Files | R2 (`ARTIFACTS` binding) |
| Auth | Better Auth: Google provider, encrypted cookie cache (`jwe`, ~5 min) |
| Tests | vitest; `Store` contract suite runs on SQLite (better-sqlite3) **and** PGlite |

## Desktop publication picker

Desktop Projects uses `GET /api/v1/library?section=published` to link local
folders to items in My publications. The response includes the signed-in
account ID and its publications in title order. Each item has an ID, title,
kind and visibility. Private and unlisted items are included for their owner.
Drafts and other accounts’ items are excluded. The response is private and
uncached. Signed-out requests receive 401.

## Local CLI previews

[Build the CLI](../../packages/cli/README.md) and open
`/notebook/local/:project/:block?` from its report. Old `/preview/` links redirect here. The main Worker supplies the
session, page, compiler and sandbox URL. The browser pairs directly with
the local daemon. A preview ID only routes requests. First use exchanges a
ten-minute, single-use URL fragment on loopback. Opening a clean URL in a
new profile shows **Request pairing code**. A user-initiated POST to
`/pair-code` prints an eight-digit code in the matching terminal via its
registration socket. The response has no code. The browser redeems the code
via the same loopback `/pair` endpoint as the fragment. This requires the
updated CLI and daemon. Stop older preview commands and restart after upgrading.
Each notebook has a private
grant stored in the browser and outside the checkout in a user-only directory.
The browser derives a bearer token for the current daemon using HMAC-SHA256
over its random nonce. The host API never receives these credentials.
Edit, run and publish permissions last only while a terminal is open.
Unless it uses `--read-only`, the CLI includes the source and its revision in the
paired response. Browser saves go to the loopback `/edit` endpoint. A 409
means the files changed on disk. The shared editor keeps the unsaved draft.
The untrusted frame
gets the selected table via the existing preview channel. It receives
neither the pairing token nor the session. Deployed previews require a matching
[usercontent build](../../workers/usercontent/README.md).

The local Publish dialog looks up pages by release ID from the project’s
`models.toml` and older browser receipts. New pages go through
**Choose how to share** before confirmation. The opening view is independent
of full notebook access. Existing pages go straight to confirmation with
their current title, visibility and access. **Sharing settings** opens an
optional draft for updates, with the opening view fixed. Applying changes
refreshes the local review. The update receipt is the third step.
Full and reproducible plans retain the complete notebook even when the
link opens a visualization or dataset. A presentation shares the CLI's
projected report or just the requested result. Review reads the local
plan and compares content digests against the current page. The file list
shows new, changed and deleted files and tables first, followed by
unchanged and excluded items. Included rows preview source or sample data
on hover, focus or tap. The final button names the audience and confirms the
upload. The CLI records the destination after a successful release.

After confirmation the signed-in browser calls `/api/v1/cli/plan`, uploads
missing Arrow ranges to `/api/v1/cli/part` in chunks up to 4 MiB, then calls
`/api/v1/cli/finalize`. The host checks ownership, revision, byte counts,
SHA-256 and Arrow framing. New local releases use the verified Arrow objects
directly. Their internal source key has a `local:` prefix. Early CLI pages
that point at a stored draft move to a `local:` key on their next update. The owner-only `GET /api/v1/cli/destinations` accepts up to
25 release IDs and returns current settings and content digests for comparison.
The public response excludes these digests.
On retry, the same owner can reuse uploaded parts and completed tables.
Plans expire after an hour. Configure a one-day R2 lifecycle rule for
`staging/cli/` to remove abandoned uploads and expired plans. Keep
`releases/cli/` durable for published versions.

Run `pnpm --filter web local:test cli-preview.spec.ts` with the compiled
binary, uv and Playwright Chromium. It uses an isolated daemon on a temporary port. This uses the local sign-in form,
creates unlisted test versions in local storage and checks the reader in a
fresh browser context after closing the CLI.

The [notebook guide](../../docs/notebooks.md) covers editing and running.
The site never runs notebook code. Its tables for hosted notebooks, workers,
runs, uploads and API tokens remain in the database but nothing writes them.
[`RunEvents`](workers/run-events.ts) is an empty Durable Object class kept so
deployments and rollbacks still find its binding.

## Routes

| Route | What |
|---|---|
| `/` | Explore public content and resume your own recent work |
| `/library` | My Library lists the pages you own, private ones included |
| `/library?tab=starred` | Starred pages |
| `/docs`, `/docs/:page` | Public docs rendered from every Markdown file in repo-root [`docs/`](../../docs/README.md), inside the library header. The sidebar is the docs file tree; a folder's `README.md` is its page. On-this-page contents, heading anchors, backlinks and edit links come from the Markdown (`app/docs/site.ts`). |
| `/docs/component-gallery` | Interactive SDK examples with parameter popovers and a split code editor. |
| `/notebook/local/:project/:block?` | Paired local notebook, editable unless `votermodels open` uses `--read-only` |
| `/m/:slug-:id` | Published notebook, dataset or artifact. Bare IDs and `/p/:id` still work. |
| `/m/:name-:id` | Open an artifact or table by its exact name in a published notebook. |
| `/datasets` | Redirects to Explore with the dataset filter |
| `/notebook/:id?`, `/notebooks/:id?`, `/files`, `/library/files` | Old links redirect to My Library |
| `/edit/:id` | Old editor links redirect to `/m/:id` |
| `/markets` | Private price comparison |
| `/api/v1/markets/input` | Session-only `POST` for a single enabled model quote |
| `/explore` | Data explorer (later) |
| `/api/auth/*` | Better Auth |
| `/api/v1/cli/*` | Plan, upload and finalize a CLI publication |
| `/api/v1/publications` | Dataset search. Per release: `download`, `input`, `restore` and `withdraw` |
| `/api/v1/inputs/:id` | Tables for the sandbox: single-use tickets, plus files made public before uploads were removed |
| `/api/v1/artifacts/:id/thumbnail/:image` | Current cover PNG, subject to artifact visibility |
| `/og/:id/:hash.png` | Link previews (later; Browser Rendering binding) |

`/api/v1` is versioned so clients keep working as the site changes. Writes
require a session cookie. Reads follow
`visibility`.

## React on the Worker

For a page like [home](app/routes/home.tsx), put reads in the route loader
and form writes in its action. The Worker uses request-scoped services for
auth and D1, renders the initial HTML, then React hydrates in the browser.
Keep anything private out of loader data unless the visitor can read it.
Use ordinary React components for the page, effects for browser APIs, and
the sandbox for user code. [UI](../../packages/ui/README.md) supplies type
styles and local fonts. Each document loads its own stylesheet.
Reserve Rubik Medium for the wordmark, app headers and primary actions.
Use Lato Bold for content titles, library headings such as **All public
content**, and headings throughout Docs. Use Lato Regular for prose.
Navigation, the table of contents, controls and tables use Figtree.
The default favicon doubles as the masthead mark. Published notebooks and
models can still supply their own favicon.
Use yellow with dark text for primary actions and the darker accent for links
on light backgrounds.

Hovering or focusing a main navigation link or a public release card lets
React Router prefetch the destination. Private cards wait for a click. The host
keeps account data private and shows a progress bar after 150 ms of navigation.

**Prototype:** on the local host, library cards and the Pages menu can show a
captured map or chart, a notebook page with its main result, or a dataset's first
rows. With the dev server running, use `node scripts/capture-previews.mjs` from
`apps/web`. The script captures each release and its linked result pages. Set
`ORIGIN=http://localhost:2730` for the prototype server and
`ACCOUNT=dev` to include that local account's private releases. Captures stay in
`.wrangler/previews` and never enter a build. [ContentPreview](app/library/ContentPreview.tsx)
falls back to the avatar. Rendering and storing previews at publish is still to do.

The gallery renders cards on the server, with a state avatar or the Models
mark for missing thumbnails. After changing the national shapes, regenerate
the small SVG outlines from `apps/web` with
`node --experimental-strip-types scripts/state-icons.mjs`.

Explore shows public releases independently. The type selector also filters
**Your recent work**, a horizontal list of your own viewed or starred notebooks
and releases. Stars come first, then the last time you opened each item. Opening
someone else's work never adds it to this strip. **My Library → Starred**
includes other authors' public releases too. My Library filters by audience
or content type.

Migration `0020_library` copies existing artifact stars. A mounted viewer posts
a view to `/api/v1/library`. A hover prefetch does not count. The prototype
filters visible metadata in memory and shows 24 items at a time. Move filtering
and paging to the database before using it for a large catalog.

Open your account menu to access **Markets**, sign out.

## Component gallery

At [Components](http://localhost:2700/docs/component-gallery), select the sliders
button next to a component name. Pick variants, change formatting and colors,
or adjust ranges directly in the popover. Choices update together, so changing
the state also updates the county or district list. **Reset controls** restores
just this example’s defaults and keeps any source edits.

Choose **Edit code** in the same popover to open the editor beside the gallery
or below it on small screens. Switch tabs to revisit edits. **Reset** restores
the example source. Changes stay local until you leave or refresh.

Try the [Combobox](http://localhost:2700/docs/component-gallery?component=Combobox)
card under **Controls** to search counties by name or FIPS code. It uses
`Select` with `searchable` and `virtualize`. The county selection stays
local because the host parameter panel accepts up to 500 enum options.

Add a standalone TSX file to [examples](app/gallery/examples) and list it
in [the catalog](app/gallery/catalog.ts). Declare controls with `useParam`.
Only checked-in examples render directly in the host. Edits run in the
isolated sandbox and replace the card preview after a successful render.

## Markdown for public pages

Append `.md` to the path, before any query string. Public HTML advertises
the corresponding URL with `<link rel="alternate" type="text/markdown">`.

| Path | Markdown content |
| --- | --- |
| `/.md` or `/index.md` | Public models and links to their summaries |
| `/skill.md` | The [Voter Models agent skill](../../.agents/skills/votermodels/SKILL.md), bundled verbatim at build time |
| `/m/:id.md` or `/m/:slug-:id.md` | Public release summary and a link to the interactive page |
| `/docs.md`, `/docs/:page.md` | A docs page's Markdown source, with repository-relative links made absolute |
| `/docs/component-gallery.md` | Component list with links to individual examples |
| `/docs/component-gallery.md?component=Slider` | A complete TSX example from the gallery |
| `/datasets.md` | Public dataset releases, IDs and version pins |

Both listings accept `?page=2` and ignore account filters and cookies.
Account settings, editors, review links and API routes have no Markdown
variant. For new public pages, register the HTML and Markdown loaders
together with `publicPage` in `app/routes.ts`. Link the alternate from
the HTML, use `markdown()` in the resource loader and escape author text
with `plain()`. Only include publicly readable data.

## Publishing

Publish from the [CLI](#local-cli-previews). Each release has its own URL and
audience and stays in place until you update it. See
[Share a result](../../docs/notebooks.md#share-a-result) for the rules.

Pages made earlier in the browser keep their covers and state avatars. The
viewer loads its header avatar and browser tab icon as separate SVG images.
The tab icon has a larger expression and bolder strokes. Without an avatar
the tab shows the Models logo. Public and unlisted viewers use saved
thumbnails for link previews. Nothing on the site edits either one now.
The owner of any page can still make it private with
`POST /api/v1/publications/:id/withdraw` and `{"version": n}`, using the
version currently shown. No button calls it.

## Portable SQL rules

The `Store` must run unchanged on SQLite-family (D1, better-sqlite3, libSQL) and
Postgres. Kysely is the query builder; nothing outside `app/server/store` writes SQL.

- Text ids generated in app code; no autoincrement/serial.
- Timestamps are integer epoch ms. JSON is `text`, parsed in app. Booleans are `0/1` integers.
- **No interactive transactions** (D1 has none): every write is one statement or a batch.
- `RETURNING` and `ON CONFLICT … DO UPDATE` are fine; nothing MySQL-only or SQLite-only.
- Migrations are Kysely migrations using only portable column types.

## Auth

- The session cookie stays on the host. The sandbox domain never sees cookies.
- Requests without a session token or authorization header skip authentication.
  Better Auth verifies the signed token and encrypted five-minute session cache
  locally. A cache miss reads D1 and returns a fresh cookie. Revocation can
  take up to five minutes to reach other browsers.
- Each Worker request has its own database client. To avoid repeated D1 schema
  queries, [auth tests](test/auth.test.ts) check the migrations against Better
  Auth on SQLite and Postgres. Apply migrations before deploying the host.
- Tokens are not accepted. A request with an `Authorization` header is anonymous,
  even alongside a valid cookie. The `apikey` table remains but nothing reads it.
- Dev: if Google credentials are absent, choose **Sign in** and enter a **Local user ID** on
  `http://localhost:2700`. Each ID creates or reopens a local test account.
  Use `dev` for the original account or separate browser profiles with IDs like
  `alice` and `bob` to test sharing. IDs are case-insensitive and accept 1–32
  letters, digits, underscores or hyphens. Anyone with access to the local
  server can use these accounts. This route is disabled off localhost.
- The authenticated host checks private artifact access before sending code to the frame.

## Config

`wrangler.jsonc` bindings: `DB` (D1), `ARTIFACTS` (R2). Vars: `USERCONTENT_ORIGIN`,
`BETTER_AUTH_URL`. Secrets in `.dev.vars` (gitignored): `BETTER_AUTH_SECRET`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Google redirect URI for local dev:
`http://localhost:2700/api/auth/callback/google`.

## Editor and viewer

Run `pnpm --filter web db:migrate:local` once, then `pnpm --filter web dev`.
Open http://localhost:2700 and sign in, then use
[`votermodels open --env local`](../../packages/cli/README.md) to edit and
publish a notebook. The [notebook editing guide](app/notebook/README.md)
covers the editor and its keyboard shortcuts.

For all offices, [build the CSV](../../pipeline/README.md#general-elections-csv)
and run `pnpm --filter @models/pipeline build:districts` for
[election-year district boundaries](../../pipeline/sources/election-districts/README.md)
before starting `dev`. If present, these public shapes and plan keys are
included in the app sandbox builds. Only the local preview build copies the generated CSV
to `/data/elections.csv` on the loopback sandbox. All local previews can
read that asset. The model uses the app's `parseTable(name, arrayBuffer)`
to read the file with string IDs. After rebuilding
the CSV, restart `dev` to refresh it. Public playground and deployed frame
builds omit the provisional asset. To publish with it, bind the CSV to a
notebook block.

The dev command builds the sandbox and demo data before starting both servers. Restart it
after SDK or sandbox changes. The standalone playground still runs separately.

[ViewerBar](app/ViewerBar.tsx) keeps the title, related views and link
sharing above each published artifact, dataset and notebook. Viewer titles
use Figtree Semibold. Signing in returns to the selected view. Owners of CLI
pages see **Edit**, which leads back to the local notebook.
**More** shows access, version history and available editing actions.
In a published notebook, **More** also includes **Files** and **Execution graph**.

Viewer links include the current title, as in `/m/state-swing-a8Kx3mPq9zRt`.
The final ID identifies the release. After checking access, the host
matches the prefix against the notebook snapshot's artifact IDs and table
names, including named outputs like `counts.by_state`. Matching is case
sensitive. **Other pages** beside the title shows the notebook, the primary result
and the other results in a fixed order. A checkmark identifies the current page.
Full releases that open on one result also expose
the remaining results with an explicit `?view=artifact` or `?view=dataset`.
Use **Copy link** on the desired view. All views have the same audience. A standalone dataset or artifact retains its
own ID and permissions.

The notebook title takes priority in a tie. An item link then includes
`?view=artifact` or `?view=dataset` to distinguish it. Unmatched prefixes
and bare IDs redirect to the current title, preserving query parameters.
Titles without letters or numbers use the bare ID. Canonical links omit
unrelated query parameters. API links use the ID alone.

Maps in the viewer start as interactive SVG. After the host
shows the model and controls, the sandbox loads WebGL in the background.
The first fitted WebGL draw replaces the SVG using the current camera and
layer values. If WebGL is unavailable or fails, the SVG stays interactive.
Append `?lite` to a viewer URL for SVG-only SDK maps. The frame receives
the renderer flag and any single-use file ticket in its URL fragment.

The host stores successful compilations in R2 at
`compiled/v1/{id}/{sourceHash}.json` before switching the published hash.
A compile error or failed write leaves the previous release in place.
A legacy release without a compiled object is compiled on first view.
The host checks access for each view. Only owners can see an unpublished
draft. For a successful compilation, the viewer includes an eager sandbox
iframe in its initial HTML. The sandbox loads alongside the host scripts.
After hydration the host connects to that same frame and sends the selected
module over a private MessagePort. The viewer reserves space for common
control layouts and only shows a loading message after a half-second wait.
The sandbox measures the page to start font loading and waits for those
fonts and the first SVG draw of each mounted SDK map. It can then reveal
the model and controls together even when Chrome pauses animation frames
in the hidden iframe. A three-second timeout covers stalled fonts and maps
with no visible layers.
Content the model fetches later can still appear after the initial render.

The separate [sandbox Worker](../../workers/usercontent/README.md)
serves the SDK and demo data. It has no D1, R2 or auth bindings.
The local shell uses `http://127.0.0.1:8788/frame` and accepts only
`http://localhost:2700` as its parent.

Run `pnpm --filter web local:test` with Playwright Chromium installed and
Google credentials unset to exercise named local accounts, private, unlisted
and public pages, My Library, the component gallery and the local editor. It creates test
accounts and publications in the local database through the CLI endpoints.

## Run it yourself

From the repository root with Node 22.18+ and pnpm 10.14.0, run:

```sh
pnpm install --frozen-lockfile
pnpm --filter web db:migrate:local
pnpm --filter web dev
```

After setup, repeat just the last command. Reapply migrations when new SQL
files land. Open http://localhost:2700 and sign in with a local ID such as
`dev`. The same command starts the frame on 127.0.0.1:8788. Leave that
terminal running and press Ctrl+C to stop both. Do not expose local sign-in
to a network. Local D1 and R2 are emulated on disk.

For single-port forwarding or a browser that blocks cross-port frames, stop
`dev` and run
`pnpm --filter web dev:same-origin`. It serves the frame from
`http://localhost:2700/__preview/frame`. The iframe and CSP sandbox still keep
model code away from the page, cookies and API. Forward just port 2700 and
open `http://localhost:2700/library`. Browser navigation to the IPv4 loopback
address redirects to localhost to match authentication. Hosted sites still
require a separate sandbox origin.
With ports 2700 and 8788 free, check it with `pnpm --filter web same-origin:test`.

### Host on your own Cloudflare account

Deploy the sandbox and authenticated host as separate Workers. The standalone
playground is independent.

1. In `apps/web/wrangler.jsonc`, set `account_id` to your Cloudflare account.
   From `apps/web`, run `pnpm exec wrangler login` and `pnpm exec wrangler whoami`
   to verify the account. Use existing resources or create them with
   `pnpm exec wrangler d1 create models` and
   `pnpm exec wrangler r2 bucket create models-artifacts`. Replace both
   database IDs and check both bucket names. Keep the bindings `DB` and
   `ARTIFACTS`.
2. Set `env.production.vars.BETTER_AUTH_URL` to your HTTPS origin and
   `USERCONTENT_ORIGIN` to a separate domain under your control reserved
   for sandbox content. Keep the top-level development URLs unchanged.
   For a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/),
   put `"routes": [{"pattern": "models.example.com", "custom_domain": true}]`
   in `env.production` with your actual hostname.
3. Register the Google OAuth callback at `<your HTTPS origin>/api/auth/callback/google`.
   In a private JSON file outside the checkout, set `BETTER_AUTH_SECRET`
   (generate with `openssl rand -hex 32`), `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`.
4. Follow the [sandbox instructions](../../workers/usercontent/README.md)
   to configure, build, test and deploy the frame first. Use the exact
   production host origin as `MODELS_HOST_ORIGIN`, without a trailing slash.
5. From `apps/web`, [build the production environment](https://developers.cloudflare.com/workers/vite-plugin/reference/cloudflare-environments/)
   and inspect the dry run before changing any remote resources.

```sh
CLOUDFLARE_ENV=production pnpm build
pnpm exec wrangler deploy --config build/server/wrangler.json --dry-run
pnpm exec wrangler d1 migrations apply models --remote --env production --config wrangler.jsonc
pnpm exec wrangler deploy --config build/server/wrangler.json --secrets-file "$HOME/models-secrets.json"
```

Use your own secrets file path. Check `/api/health`, Google sign-in and
`/datasets` on your domain. If using a fork, review the separate playground
account ID and CI targets before enabling automatic deployment.

## Deploy

Pushes to `main` deploy both the [static playground](playground/README.md#deployment-targets)
and the authenticated host. To redeploy only the host, run the CI workflow on
`main` with target `models-web`. CI builds with `CLOUDFLARE_ENV=production` alongside the
other checks. Once they all pass, it runs remote D1 migrations and deploys the
sandbox followed by the host with its production bindings
to `https://votermodels.com`.
Page visits to `www` and the old workers.dev host redirect there. API requests don't
redirect, so API clients must use the new origin.
The CI token also needs Workers Routes edit on the votermodels.com zone. CI has
no generated district boundaries, so its sandbox deploy leaves them out.

GitHub secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts edit, D1 edit, R2
read), `BETTER_AUTH_SECRET`, and optionally `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` (prod redirect URI
`https://votermodels.com/api/auth/callback/google`).
Without Google, production has no sign-in. Dev sign-in only runs on localhost.
Set the optional `POLYMARKET_OWNER_EMAIL` secret to the one verified Google
email allowed to look up events and use live prices.

### Delete retired hosted content

Hosted drafts, uploads and pages made on the site are no longer editable.
[cleanup-hosted.ts](scripts/cleanup-hosted.ts) removes them for good. It keeps
every page published with the CLI, and anything those pages still load. From `apps/web`

1. Deploy the removal of hosted notebooks. The script refuses to delete before that.
2. Preview with `node scripts/cleanup-hosted.ts --production --profile personal`.
   This only reads. The list includes account names and emails, so don't share it.
3. Back up the database outside the repository with `pnpm exec wrangler d1 export models
   --remote --env production --config wrangler.jsonc --profile personal --output <file>`.
   The export has private data and doesn't include stored files.
4. Run the preview command again with the `--delete <code>` it printed. The code
   changes if the content does. If it stops partway, preview and run it again.

Use `--local` to try it on local data. Local notebooks that read a deleted site
dataset need a new source. The script clears the retired tables without
dropping them. Files from interrupted uploads and replaced thumbnails aren't
recorded in the database, so they stay in the bucket.

## Planned host responsibilities

- Copy query params into the iframe's `#fragment`; reflect `paramChange` back
  into the URL.
- Forward console output and replace a frame that stops answering pings.

## Planned /explore

A planned first-party view using the SDK and the same data catalog as the playground.

- Catalog sidebar from the manifest: tables by level (state / county / cd), then kind.
- Pick a column → mapped immediately; scale from column metadata; missing units
  gray (coverage visible: CT/AK gaps, Senate fallbacks).
- Formula bar (`data`'s `expr`).
- Unit inspector: click a unit → every value from every table, plus history.
- Scatter (column vs column, brushing highlights the map) and per-unit time series.
- State in the URL. **Copy as code** / **Open as artifact** turns any explorer
  state into an idiomatic artifact file.

## Dependencies

The host shares [artifact metadata](../../packages/protocol/src/artifact.ts)
with the store and uses the same compiler as the browser editor. Only the
sandbox imports and executes compiled artifact modules.

## Work on it independently

`pnpm --filter web dev` runs everything locally with Wrangler's emulated D1/R2.
Store tests need no Workers runtime.

## Notebook releases

Migration `0018_publications` adds a stable publication per entry point and
immutable numbered release records. Each release stores its permitted source
projection and references independent Arrow objects in R2. It never puts table
bytes in TSX. Reads check current visibility. Only owners can browse prior
versions.

The `input` subroute issues a short-lived ticket for a sandbox read. The
`download`, `restore` and `withdraw` operations all check the version.
See [the notebook guide](../../docs/notebooks.md) and `test/publications.test.ts`
for the sharing rules and two-dialect integration tests.

The [bundled dataset catalog](app/server/catalog.ts) serves repository
notebooks through the same publication and download APIs.
Only the public build inputs enter the host bundle. The dataset listing
and Markdown index use the same search and pagination as the input picker.

## Tables in a published model

A visualization bound to a notebook block reads its frozen table with
`selectedTable()`. The host grants each preview one read for 30 seconds and
the sandbox fetches it directly without cookies. No file bytes travel over the
preview port.

```tsx
import { selectedTable } from "@models/data";

const table = await selectedTable();
export default function Model() {
  return <p>{table ? table.total + " rows" : "No table is bound to this view."}</p>;
}
```

It returns a table with `columns` (names), `rows` (records)
and `total` (row count). Without a selection, `selectedTable()` returns
null, including on older pages that asked each viewer to choose a file.
`publicTable(id)` reads a file that its owner made public before uploads were
removed. Those files stay readable for the models that use them. The static
playground has neither helper nor access to these routes.

## Polymarket model input

A model can read one Polymarket outcome. The input name and token are part of
its source. Prices are never saved by the host.

To bind a model, put the declaration on line one, replace the
illustrative token with yours and use the same name in the hook.

```tsx
// @market weight polymarket 123
import { useMarket } from "@models/ui";

export default function Model() {
  const quote = useMarket("weight");
  return <p>{quote?.midpoint ?? "No current two-sided price"}</p>;
}
```

The production configuration sets `MODEL_MARKET_PROVIDER=polymarket`.
Hosted reads also require a verified browser session
matching the `POLYMARKET_OWNER_EMAIL` secret. Omitting the secret disables
hosted access for everyone. On localhost only, setting the provider in
`.dev.vars` without an owner allows synthetic dev accounts to test it.
Only enable this for authorized use. Publishing a model grants no access
to prices. The host checks the viewer on open and once a minute while visible.
`useMarket` exposes bid, ask, midpoint, status and time checked. A failed
refresh or an expired check clears the live price. The static playground
has no market transport.

## Private market comparison

The separate comparison on **Markets** starts with simulated quotes.
It does not enable model access, store prices or trade.

Only enable providers for uses covered by your permissions. See the
[provider notes](app/server/markets/README.md). To enable an authorized
source, set `MARKET_DATA_PROVIDERS` in the host's local `.dev.vars` or Worker
environment to a comma-separated selection of `kalshi` and `polymarket`.
An unset or empty value disables comparison requests. The same owner check
applies to Polymarket here. Enabling Kalshi allows all signed-in viewers
to request Kalshi prices, so leave it disabled on shared installations
unless the provider allows that use.

Enter a Kalshi binary market ticker and/or the decimal token ID of a
Polymarket outcome. Check the contract terms yourself before comparing.
**Check prices** requests a snapshot. Optional one-minute polling uses
the last submitted IDs and skips hidden tabs. **Clear** stops it. The
timestamp records when Models checked, not when the last trade happened.
The page shows missing sides and provider errors separately. The endpoint
requires a browser session and only calls the hardcoded quote APIs. The
UI polling interval is not a server-side rate limit.

## Library prototype

In a separate worktree, install with `pnpm install --frozen-lockfile`, then
run `pnpm --filter web db:migrate:local` and `pnpm --filter web prototype`.
Open [localhost:2730](http://localhost:2730). The sandbox listens on
127.0.0.1:8793. The prototype uses separate local session cookies so signing
in here leaves the usual development host alone.

`pnpm --filter web local:test library.spec.ts` covers desktop and phone
layouts on the regular dev server. With the prototype running, set
`VIEWER_TEST_URL=http://localhost:2730` and use
`pnpm --filter web exec playwright test test/library.spec.ts --workers=1`.
Tests use synthetic local accounts and private releases.

Published datasets use the same table header in the notebook side panel and
the full page. Copy the versioned dataset reference beside the source to
reuse it in another notebook. A result without its own dataset shows its
parent release ID instead. Search covers all columns in the first 50,000
rows, with 25 rows per page. **Download** saves the complete Arrow file.

## Desktop sign-in

The desktop app opens `/desktop/sign-in` in the system browser. After Google
sign-in, the user confirms the account. The site sends a single-use code to
the app's loopback listener on 127.0.0.1. Better Auth checks the original
state, PKCE verifier and browser session and creates a separate desktop
session at `/api/auth/electron/token`. The code expires after one minute.
The Google callback stays on the website. No new Google client or database
migration is needed. Deploy the host before using browser sign-in in a
desktop build.
